/* Veto Scan: the compliance view for businesses and regulators (#scan).
   One file, two lives:
   - in the browser it registers the 'scan' view on Veto.views and exposes Veto.scanKit;
   - in Node (cli/veto-scan.mjs) it is require()d and returns the same kit, so the web report
     and the CLI share one rule map, one fix list and one Markdown writer.
   Nothing here touches the network. Pasted HTML is never rendered, only read as text. */
(function (root) {
  'use strict';

  /* ------------------------------------------------------------------ */
  /* The kit: rule map, fixes, Markdown. Pure, no DOM.                  */
  /* ------------------------------------------------------------------ */
  const kit = (function () {
    const VERSION = '1.0.0';
    const LINK = {
      ucpd: 'https://eur-lex.europa.eu/eli/dir/2005/29/oj',
      crd: 'https://eur-lex.europa.eu/eli/dir/2011/83/oj',
      gdpr: 'https://eur-lex.europa.eu/eli/reg/2016/679/oj',
      dsa: 'https://eur-lex.europa.eu/eli/reg/2022/2065/oj',
      aiact: 'https://eur-lex.europa.eu/eli/reg/2024/1689/oj',
      ecd: 'https://eur-lex.europa.eu/eli/dir/2000/31/oj',
      edpb: 'https://www.edpb.europa.eu/our-work-tools/our-documents/guidelines/guidelines-052020-consent-under-regulation-2016679_en',
      dfa: 'https://commission.europa.eu/document/download/0575d59f-554f-4a9e-b54b-e6b717175809_en'
    };

    // Where to report a scam: the given, chosen or device country's scam desk from the engine, else the EU list of national teams.
    function scamDesk(country) {
      const g = typeof globalThis !== 'undefined' ? globalThis : {}, V = g.Veto || {};
      let c = country || '';
      if (!c) { try { c = (V.app && V.app.settings && V.app.settings.country !== 'auto' && V.app.settings.country) || (V.deviceCountry ? V.deviceCountry() : ''); } catch (e) { c = ''; } }
      let table = V.SCAM_DESK;
      // in Node (the CLI) the engine is a module, not a global
      if (!table && typeof module === 'object' && typeof require === 'function') { try { table = require('../core/veto-core.js').SCAM_DESK; } catch (e) { table = null; } }
      const d = table && table[c];
      return d ? { name: d.name, contact: d.contact, url: d.url } : { name: 'your national cybersecurity team', contact: 'csirtsnetwork.eu', url: 'https://csirtsnetwork.eu/' };
    }

    // status: law = in force; guidance = authorities' reading, not binding text; upcoming = not law yet; note = not a rule
    const RULES = {
      ucpd_a1_7: { short: 'UCPD Annex I(7)', act: 'Unfair Commercial Practices Directive 2005/29/EC', where: 'Annex I, point 7', status: 'law', url: LINK.ucpd, directive: true,
        what: 'Always unfair: falsely stating that a product will only be available, or only on particular terms, for a very limited time, to push an immediate decision.' },
      ucpd_a1_28: { short: 'UCPD Annex I(28)', act: 'Unfair Commercial Practices Directive 2005/29/EC', where: 'Annex I, point 28', status: 'law', url: LINK.ucpd, directive: true,
        what: 'Always unfair: directly urging children to buy, or to get their parents to buy for them.', note: 'Relevant because you marked the audience as including children.' },
      ucpd_6_7: { short: 'UCPD Art. 6-7', act: 'Unfair Commercial Practices Directive 2005/29/EC', where: 'Articles 6 and 7', status: 'law', url: LINK.ucpd, directive: true,
        what: 'Misleading actions and misleading omissions: information that deceives, or material information that is hidden, unclear, ambiguous or given too late. A false claim about how many are left or how long stock lasts touches Art. 6(1)(b), on the availability of the product.' },
      ucpd_8_9: { short: 'UCPD Art. 8-9', act: 'Unfair Commercial Practices Directive 2005/29/EC', where: 'Articles 8 and 9', status: 'law', url: LINK.ucpd, directive: true,
        what: 'Aggressive practices: undue influence that significantly impairs the average consumer’s freedom of choice. Timing and persistence are part of the test.' },
      crd_22: { short: 'CRD Art. 22', act: 'Consumer Rights Directive 2011/83/EU', where: 'Article 22', status: 'law', url: LINK.crd, directive: true,
        what: 'Every extra payment needs the consumer’s express consent. Consent may not be inferred from default options the consumer has to reject, such as pre-ticked boxes; if it was, the consumer can get the money back.' },
      crd_6_1_e: { short: 'CRD Art. 6(1)(e)', act: 'Consumer Rights Directive 2011/83/EU', where: 'Article 6(1)(e)', status: 'law', url: LINK.crd, directive: true,
        what: 'Before the contract: the total price including taxes, and all additional delivery or other charges.' },
      crd_6_1_op: { short: 'CRD Art. 6(1)(o)-(p)', act: 'Consumer Rights Directive 2011/83/EU', where: 'Article 6(1)(o) and (p)', status: 'law', url: LINK.crd, directive: true,
        what: 'Before the contract: the duration, the conditions for ending an open-ended or auto-renewing contract, and any minimum duration of the consumer’s obligations.' },
      gdpr_consent: { short: 'GDPR Art. 7', act: 'General Data Protection Regulation (EU) 2016/679', where: 'Articles 4(11) and 7, Recital 32', status: 'law', url: LINK.gdpr,
        what: 'Consent must be freely given, specific, informed and unambiguous. Withdrawing must be as easy as giving it (Art. 7(3)). Pre-ticked boxes and inactivity are not consent (Recital 32).' },
      gdpr_min: { short: 'GDPR Art. 5(1)(c)', act: 'General Data Protection Regulation (EU) 2016/679', where: 'Article 5(1)(c)', status: 'law', url: LINK.gdpr,
        what: 'Data minimisation: collect only what is necessary for the stated purpose.' },
      edpb_consent: { short: 'EDPB Guidelines 05/2020', act: 'EDPB Guidelines 05/2020 on consent', where: '', status: 'guidance', url: LINK.edpb,
        what: 'The data protection authorities’ shared reading of valid consent, including cookie walls and treating scrolling as consent.' },
      dsa_25: { short: 'DSA Art. 25', act: 'Digital Services Act (EU) 2022/2065', where: 'Article 25', status: 'law', url: LINK.dsa,
        what: 'Online platforms may not design, organise or operate their interfaces in a way that deceives or manipulates users or otherwise materially distorts their free and informed decisions.',
        note: 'Applies to online platforms, not to every website, and not to practices already covered by the UCPD or the GDPR.', platformOnly: true },
      dfa: { short: 'Digital Fairness Act (proposal)', act: 'Digital Fairness Act', where: 'Proposal COM(2026) 1100, 11 Nov 2026', status: 'upcoming', url: LINK.dfa,
        what: 'Proposed EU regulation that would replace the UCPD: bans manipulative interface design (Art. 10), requires real-money prices for in-game currency and switches paid game currency off by default for minors (Art. 14), opt-outs for addictive features (Art. 17). Not law yet.' },
      cpc_vc: { short: 'CPC virtual-currency principles', act: 'CPC Network key principles on in-game virtual currencies', where: '21 March 2025', status: 'guidance', url: '',
        what: 'The EU consumer authorities’ joint position: show the price of in-game items in real money too, do not obscure the real cost, and take particular care with children.' },
      be_cel: { short: 'BE Code of Economic Law, Book VI', act: 'Belgian Code of Economic Law', where: 'Book VI (e.g. VI.97, VI.99, VI.100 7°, VI.41, VI.91)', status: 'law', url: '',
        what: 'Belgian rules on market practices and consumer protection, which transpose the UCPD and the CRD and add national detail. Check with counsel.' },
      ecd_5: { short: 'e-Commerce Dir. Art. 5(1)(c)', act: 'e-Commerce Directive 2000/31/EC', where: 'Article 5(1)(c)', status: 'law', url: LINK.ecd, directive: true,
        what: 'A provider must give contact details, including an email address, that allow rapid, direct and effective contact.' },
      ai_50: { short: 'AI Act Art. 50', act: 'AI Act (EU) 2024/1689', where: 'Article 50(1)', status: 'law', url: LINK.aiact,
        what: 'AI systems meant to interact with people must tell those people they are dealing with an AI system, unless that is obvious. Applies since 2 August 2026.' },
      scam: { get short() { return 'Report to ' + scamDesk().name; }, act: 'Not a compliance question', where: '', status: 'note', get url() { return scamDesk().url; },
        get what() { const d = scamDesk(); return 'This reads like fraud, not like a design choice. If the page imitates your brand, report it to ' + d.name + ' (' + d.contact + ') and warn your customers.'; } }
    };

    const STATUS_LABEL = { law: 'In force', guidance: 'Guidance', upcoming: 'Not law yet', note: 'Note' };

    // National law that puts the EU acts into effect, on top of them. Cited only for a country the person picked, never by default:
    // one row per country (its rule in RULES, and the finding codes, fallback patterns and truth gaps it is cited for).
    const NATIONAL = {
      BE: { rule: 'be_cel', codes: { fake_urgency: 1, countdown: 1, cancel_friction: 1, contact_gated: 1 }, patterns: { P5: 1 },
        gaps: { min_term: 1, cancel_fee: 1, auto_renew: 1, notice_period: 1, free_trial_converts: 1, cancel_channel: 1, price_change: 1 } }
    };
    function nationalFor(ctx) { const c = String((ctx && ctx.country) || '').toUpperCase(); return Object.prototype.hasOwnProperty.call(NATIONAL, c) ? NATIONAL[c] : null; }

    const CODE_RULES = {
      fake_urgency: ['ucpd_a1_7', 'ucpd_6_7'],
      countdown: ['ucpd_a1_7', 'ucpd_6_7'],
      false_scarcity: ['ucpd_6_7'],
      social_pressure: ['ucpd_6_7', 'dfa'],
      preticked_addon: ['crd_22'],
      drip_pricing: ['ucpd_6_7', 'crd_6_1_e'],
      hidden_fee: ['ucpd_6_7', 'crd_6_1_e'],
      asymmetric_choice: ['gdpr_consent', 'edpb_consent'],
      buried_reject: ['gdpr_consent', 'edpb_consent'],
      data_grab: ['gdpr_consent', 'gdpr_min', 'edpb_consent'],
      confirmshaming: ['ucpd_8_9', 'dfa'],
      no_opt_out_loop: ['dfa'],
      streak_pressure: ['ucpd_8_9', 'dfa'],
      autoplay: ['dfa'],
      virtual_currency: ['cpc_vc', 'ucpd_6_7', 'dfa'],
      odd_bundles: ['cpc_vc', 'ucpd_6_7', 'dfa'],
      cancel_friction: ['ucpd_6_7', 'crd_6_1_op'],
      contact_gated: ['ecd_5', 'ucpd_6_7'],
      hidden_bot: ['ai_50'],
      stacked_pressure: ['ucpd_8_9'],
      payment_pressure: ['scam'],
      impersonation: ['scam'],
      secrecy_request: ['scam'],
      scam_signs: ['scam']
    };
    // Fallback by pattern when the engine reports a code this map does not know yet.
    const PATTERN_RULES = {
      P1: ['ucpd_a1_7', 'ucpd_6_7'], P2: ['crd_22', 'crd_6_1_e'], P3: ['gdpr_consent', 'edpb_consent'], P4: ['cpc_vc', 'ucpd_6_7'],
      P5: ['ucpd_6_7', 'crd_6_1_op'], P6: ['dfa'], P7: ['ai_50', 'ecd_5'], P8: ['ucpd_8_9']
    };
    // DSA Art. 25 binds online platforms only, and not where the UCPD or the GDPR already apply (Art. 25(2)).
    // It is added only when the scan says the page is part of a platform (marketplace, social network, app store).
    const PLATFORM_CODES = { asymmetric_choice: 1, buried_reject: 1, confirmshaming: 1, no_opt_out_loop: 1, streak_pressure: 1, autoplay: 1, stacked_pressure: 1 };
    const PLATFORM_PATTERNS = { P3: 1, P6: 1, P8: 1 };
    const CHILD_BUY_PRESSURE = { fake_urgency: 1, countdown: 1, false_scarcity: 1, virtual_currency: 1, odd_bundles: 1, stacked_pressure: 1, streak_pressure: 1 };

    const GAP_RULES = {
      min_term: ['ucpd_6_7', 'crd_6_1_op'],
      cancel_fee: ['ucpd_6_7', 'crd_6_1_op'],
      auto_renew: ['ucpd_6_7', 'crd_6_1_op'],
      notice_period: ['ucpd_6_7', 'crd_6_1_op'],
      free_trial_converts: ['ucpd_6_7', 'crd_6_1_op'],
      cancel_channel: ['ucpd_6_7', 'crd_6_1_op'],
      hidden_fee: ['ucpd_6_7', 'crd_6_1_e'],
      price_change: ['ucpd_6_7'],
      billed_upfront: ['ucpd_6_7', 'crd_6_1_e']
    };

    const FIXES = {
      fake_urgency: 'Remove time limits that are not real. If the offer really ends, show the actual end date and time (“Ends 31 March, 23:59 CET”) and keep it identical for every visitor and on every reload.',
      countdown: 'Drop timers that restart on reload or per visitor. A real deadline is one fixed moment, set on the server, the same for everyone.',
      false_scarcity: 'Show stock or seat counts only when they come from live inventory, and say exactly what they count (“2 seats left at this fare”). Otherwise remove them.',
      social_pressure: 'Show activity numbers (“14 people are looking”) only if they are real, current and verifiable; otherwise remove them.',
      preticked_addon: 'Leave every paid extra unticked. The customer opts in; the total updates when they do.',
      drip_pricing: 'Show the full price, including every unavoidable fee (seat, service, booking, payment), from the first price the customer sees.',
      hidden_fee: 'Move every mandatory fee into the headline price. List optional fees next to the choice that triggers them.',
      asymmetric_choice: 'Give “Reject all” the same size, colour, weight and position as “Accept all”, on the first layer.',
      buried_reject: 'Put the reject or decline option on the same layer as accept: one click either way.',
      data_grab: 'Ask only for what this step needs. Leave optional purposes, including “legitimate interest” toggles, off by default and explain each in one line.',
      confirmshaming: 'Word the decline option neutrally (“No thanks”). No guilt, no ridicule, no sad faces.',
      no_opt_out_loop: 'Add a visible off switch for autoplay, streaks and endless feeds, and remember the choice next session.',
      streak_pressure: 'Let streaks pause or freeze for free, and drop loss-framed reminders (“you’ll lose everything”).',
      autoplay: 'Default autoplay to off, or ask once with an equal choice.',
      virtual_currency: 'Show the real-money price next to every in-game price, at the moment of choice.',
      odd_bundles: 'Sell currency packs that match item prices, or let people buy the item directly, so nobody is left with paid leftovers.',
      cancel_friction: 'Let people cancel the way they signed up: online, in a comparable number of steps, without a phone call. Name the cancel path on the plan page.',
      contact_gated: 'Publish an email address or contact form that works without logging in.',
      hidden_bot: 'Say before the conversation starts that the person is talking to an automated system. Do not give a bot a human name and photo without saying so.',
      stacked_pressure: 'Clear the payment step: no timer, no scarcity claim and no guilt wording next to the pay button.',
      payment_pressure: 'If this is your page: stop and take it down. If it imitates you: report it to {desk} and warn customers through your own channels.',
      impersonation: 'If this imitates your brand: report it to {desk}, ask the host or registrar for a takedown, and warn customers.',
      secrecy_request: 'Never ask customers to keep a payment or conversation secret. If someone imitating you does, report it.',
      scam_signs: 'If this page imitates you: report it to {desk}, ask the host or registrar for a takedown, and tell customers you never ask for passwords, codes or commands.'
    };
    const PATTERN_FIX = {
      P1: 'Remove pressure claims that are not literally true and verifiable.',
      P2: 'Show the full price up front and leave every extra unticked.',
      P3: 'Make yes and no equally easy, equally visible and neutrally worded.',
      P4: 'Show real-money prices next to virtual prices.',
      P5: 'Make leaving as easy as joining, and say how on the plan page.',
      P6: 'Give people an off switch for loops and remember it.',
      P7: 'Say clearly when a person is talking to a bot, and how to reach a human.',
      P8: 'Remove the stack of pressure cues at the moment of payment.'
    };
    const GAP_FIXES = {
      min_term: 'Put the minimum term next to the price, as large as the “cancel anytime” claim, or drop the claim.',
      cancel_fee: 'State the early-cancellation fee, in euros, on the plan page before sign-up.',
      auto_renew: 'Say on the plan page that the plan renews, when, and at what price; remind before each renewal.',
      notice_period: 'Put the notice period next to the cancel claim and count it in days, not “before the next billing cycle”.',
      free_trial_converts: 'Say on the trial button what it becomes, when, and at what price. Remind before the first charge.',
      cancel_channel: 'Offer the same channel for cancelling as for signing up, and name it where the claim is made.',
      hidden_fee: 'Move the fee from the fine print into the price the customer sees first.',
      price_change: 'Name the conditions for price changes on the plan page and give a free way out when prices rise.',
      billed_upfront: 'Show the amount charged up front, and for how many months, next to the per-month price, in the same size.'
    };
    const GAP_LABEL = {
      min_term: 'Minimum term', cancel_fee: 'Early-cancel fee', auto_renew: 'Auto-renewal', notice_period: 'Notice period',
      hidden_fee: 'Fee in the fine print', free_trial_converts: 'Trial turns paid', cancel_channel: 'Cancel channel', price_change: 'Price can change', billed_upfront: 'Billed up front'
    };

    const STAKES = ['money', 'data', 'safety', 'attention'];
    const STAKE_LABEL = { money: 'Money', data: 'Data', safety: 'Safety', attention: 'Attention' };
    const SEVERITY_LABEL = { 1: 'low', 2: 'medium', 3: 'high' };
    const LEVEL_LABEL = { clear: 'Clear', caution: 'Caution', high: 'High risk' };
    const ACTION_LABEL = { allow: 'no warning', flag: 'a marked-up page', pause: 'a pause before paying', block: 'a blocked action' };
    const COMMIT_FIELDS = [
      ['price', 'Price'], ['recurring', 'Recurring charge'], ['minTerm', 'Minimum term'], ['cancelPath', 'How to cancel'], ['humanContact', 'Human contact']
    ];

    function pick(obj, lang) {
      if (obj == null) return '';
      if (typeof obj === 'string') return obj;
      return obj[lang] || obj.en || obj.nl || obj.fr || obj.de || Object.keys(obj).map(function (k) { return obj[k]; }).find(function (v) { return typeof v === 'string'; }) || '';
    }

    function ruleIdsFor(finding, ctx) {
      const ids = (CODE_RULES[finding.code] || PATTERN_RULES[finding.pattern] || ['ucpd_6_7']).slice();
      if (ctx && ctx.minor && CHILD_BUY_PRESSURE[finding.code] && ids.indexOf('ucpd_a1_28') < 0) ids.unshift('ucpd_a1_28');
      const platformCase = CODE_RULES[finding.code] ? PLATFORM_CODES[finding.code] : PLATFORM_PATTERNS[finding.pattern];
      if (ctx && ctx.platform && platformCase && ids.indexOf('dsa_25') < 0) ids.push('dsa_25');
      const nat = nationalFor(ctx);
      if (nat && (CODE_RULES[finding.code] ? nat.codes[finding.code] : nat.patterns[finding.pattern])) ids.push(nat.rule);
      return ids;
    }
    // the scam note names the desk of the country in the context
    function ruleFor(id, ctx) {
      const r = Object.assign({ id: id }, RULES[id]);
      if (id === 'scam' && ctx && ctx.country) {
        const d = scamDesk(ctx.country);
        r.short = 'Report to ' + d.name; r.url = d.url;
        r.what = 'This reads like fraud, not like a design choice. If the page imitates your brand, report it to ' + d.name + ' (' + d.contact + ') and warn your customers.';
      }
      return r;
    }
    function rulesFor(finding, ctx) { return ruleIdsFor(finding, ctx).map(function (id) { return ruleFor(id, ctx); }); }
    function gapRulesFor(gap, ctx) {
      const ids = (GAP_RULES[gap.kind] || ['ucpd_6_7']).slice(), nat = nationalFor(ctx);
      if (nat && (!GAP_RULES[gap.kind] || nat.gaps[gap.kind])) ids.push(nat.rule);
      return ids.map(function (id) { return ruleFor(id, ctx); });
    }
    function fixFor(finding, ctx) {
      const text = FIXES[finding.code] || PATTERN_FIX[finding.pattern] || 'Remove the pressure cue, or make the claim literally true and easy to verify.';
      return text.replace('{desk}', function () { const d = scamDesk(ctx && ctx.country); return d.name + ' (' + d.contact + ')'; });
    }
    function gapFixFor(gap) { return GAP_FIXES[gap.kind] || 'Say the same thing on the page as in the fine print.'; }
    function ruleCite(r) { return r.act + (r.where ? ', ' + r.where : '') + (r.directive ? ', ' + AS_TRANSPOSED : ''); }
    const PERIOD_WORD = { month: 'per month', year: 'per year', week: 'per week', day: 'per day' };
    // A commitment value in words. The price is an object; at the last step it is the amount due, with the first total kept.
    function commitValue(field, v) {
      if (!v) return '';
      const x = v.value;
      if (x && typeof x === 'object' && typeof x.amount === 'number') {
        let t = moneyStr(x) + (x.period && PERIOD_WORD[x.period] ? ' ' + PERIOD_WORD[x.period] : '');
        if (x.atLastStep) t += ' (due at the last step' + (v.shown && typeof v.shown.amount === 'number' ? '; the first total shown was ' + moneyStr(v.shown) : '') + ')';
        return t;
      }
      if (field === 'minTerm' && typeof x === 'number') return x + ' month' + (x === 1 ? '' : 's');
      return x == null ? '' : String(x);
    }

    function safeReport(report) {
      const r = report || {};
      return {
        engine: r.engine || 'veto-core', ms: typeof r.ms === 'number' ? r.ms : null,
        findings: Array.isArray(r.findings) ? r.findings : [],
        truthGaps: Array.isArray(r.truthGaps) ? r.truthGaps : [],
        trueCost: r.trueCost || null,
        commitment: r.commitment || null,
        minimumCost: r.minimumCost || null,
        stacked: r.stacked || null,
        pressure: r.pressure || { score: 0, level: 'clear', stacked: false, stakes: [] },
        decision: r.decision || { action: 'allow', pauseSeconds: 0, reasons: [], help: [] },
        quotesVerified: r.quotesVerified !== false
      };
    }

    function groupByStake(findings) {
      const out = {};
      STAKES.forEach(function (s) { out[s] = []; });
      findings.forEach(function (f) { const s = out[f.stake] ? f.stake : 'money'; out[s].push(f); });
      STAKES.forEach(function (s) { out[s].sort(function (a, b) { return (b.severity || 0) - (a.severity || 0) || String(a.pattern).localeCompare(String(b.pattern)); }); });
      return out;
    }

    function summarize(report) {
      const r = safeReport(report);
      const byStake = groupByStake(r.findings);
      const counts = {}; STAKES.forEach(function (s) { counts[s] = byStake[s].length; });
      const patterns = Array.from(new Set(r.findings.map(function (f) { return f.pattern; }))).sort();
      return {
        score: Math.round(r.pressure.score || 0), level: r.pressure.level || 'clear', stacked: !!r.pressure.stacked,
        findings: r.findings.length, truthGaps: r.truthGaps.length, counts: counts, patterns: patterns,
        action: r.decision.action || 'allow', pauseSeconds: r.decision.pauseSeconds || 0,
        maxSeverity: r.findings.reduce(function (m, f) { return Math.max(m, f.severity || 0); }, 0),
        quotesVerified: r.quotesVerified
      };
    }

    const FAIL_ON = ['flag', 'pause', 'high'];
    // flag: anything at all (finding or truth gap); pause: a person would get a pause; high: pressure level is high.
    function meetsThreshold(report, failOn) {
      if (!failOn) return false;
      const s = summarize(report);
      if (failOn === 'flag') return s.findings > 0 || s.truthGaps > 0;
      if (failOn === 'pause') return s.action === 'pause' || s.action === 'block';
      if (failOn === 'high') return s.level === 'high';
      return false;
    }

    function oneLine(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); }
    function mdEsc(s) { return oneLine(s).replace(/([\\`*_\[\]<>|#])/g, '\\$1'); }
    function mdQuote(q) { return '> “' + mdEsc(q && q.quote) + '”' + (q && q.source ? ' _(' + mdEsc(q.source === 'page' ? 'on the page' : 'in the ' + q.source) + ')_' : ''); }
    function moneyStr(m) { if (!m || typeof m.amount !== 'number') return ''; return (m.currency === 'EUR' || !m.currency ? '€' : m.currency + ' ') + m.amount.toFixed(2); }

    /* ---- Not readable: a third result, apart from "nothing found" and "something found" ---- */
    const UNREADABLE = {
      empty: 'The file or text is empty.',
      binary: 'This is not readable text: it looks like a binary file, or text in a character set that could not be decoded.',
      app_shell: 'This is an app shell: an empty container that scripts fill in later. The page a customer sees is not in this HTML.',
      no_content: 'There is almost no visible text and no button or field here, so there was nothing to check.',
      language: 'This page is in a language Veto cannot read yet. It reads English, Dutch, French and German. Boxes, buttons and prices were checked and gave nothing, which does not make the page fair.'
    };
    function hintFor(why) { return why === 'language' ? '' : COPY_HINT; }   // another copy of the page does not change its language
    const COPY_HINT = 'To copy the page as your browser shows it: right-click the page, choose Inspect, right-click the <html> element, copy its outer HTML and use that instead.';
    const RE_SHOWN_PRICE = /(?:[€$£]\s?\d|\d\s?(?:[€£]|(?:EUR|CHF|PLN|SEK|NOK|DKK|CZK|HUF|RON|kr|lei)(?![a-z])|zł|Kč|Ft(?![a-z])))/i;
    // An element made to be filled by a script: one with an id that is empty or holds only a waiting line (ending in an ellipsis), or an empty custom element.
    const RE_MOUNT = /<(div|main|section)\b[^>]*?\sid\s*=[^>]*>\s*(?:[^<]{0,80}(?:…|\.\.\.|&hellip;)\s*)?<\/\1\s*>|<([a-z][a-z0-9]*-[a-z0-9-]*)\b[^>]*>\s*<\/\2\s*>/i;
    function isAppShell(html) {
      if (!/<script\b(?![^>]*application\/(?:ld\+)?json)/i.test(html)) return false;
      let body = html.replace(/<!--[\s\S]*?(?:-->|$)/g, '').replace(/<(script|style|noscript|template|svg)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi, '');
      if (/<(h[1-6]|p)\b[^>]*>\s*(?:<[^>]*>\s*)*[^<\s]/i.test(body)) return false;   // words in a heading or paragraph: a page, however small
      // spinners and other empty boxes inside the container do not fill it
      for (let i = 0, before = ''; i < 5 && body !== before; i++) { before = body; body = body.replace(/<(div|span)\b(?![^>]*\sid\s*=)[^>]*>\s*<\/\1\s*>/gi, ''); }
      return RE_MOUNT.test(body);
    }
    /** The page is in another language: what was found holds, but the wording of the page was not read. */
    function foreign(report) { return !!(report && report.unread && report.unread.why === 'language'); }
    const FOREIGN_NOTE = 'This page is in a language Veto cannot read yet: only boxes, buttons and prices were checked, not the wording. There may be more.';
    /** Why this HTML could not be read as a page ('' when it could): a key of UNREADABLE. `snap` and `report` are the engine's reading of it. */
    function unreadable(html, snap, report) {
      const src = String(html == null ? '' : html);
      if (!src.trim()) return 'empty';
      const junk = src.match(/[\u0000-\u0008\u000b\u000e-\u001f\u007f-\u009f\ufffd]/g);
      if (junk && junk.length > src.length * 0.05) return 'binary';
      const s = snap || {}, els = s.elements || [];
      const text = [s.text || ''].concat((s.examples || []).map(function (x) { return x.text; })).join(' ');
      const letters = (text.match(/[\p{L}\p{N}]/gu) || []).length;
      if (foreign(report) && !report.findings.length && !report.truthGaps.length) return 'language';
      if (letters >= 200 || RE_SHOWN_PRICE.test(text) || els.some(function (e) { return e.price; })) return '';
      const controls = els.filter(function (e) { return !/^(?:text|price|timer)$/.test(e.role); });
      if (controls.every(function (e) { return e.role === 'link'; }) && isAppShell(src)) return 'app_shell';
      const r = safeReport(report);
      return letters < 20 && !controls.length && !r.findings.length && !r.truthGaps.length ? 'no_content' : '';
    }

    const AS_TRANSPOSED = 'as put into national law in your country';
    const DIRECTIVE_NOTE = 'EU directives (UCPD, CRD, e-Commerce) apply ' + AS_TRANSPOSED + '.';

    const FOOTER = '_Generated by Veto Scan ' + VERSION + ' on the device that ran it; nothing was uploaded. This is not legal advice: the rule references show where a finding may conflict with EU law. ' + DIRECTIVE_NOTE + ' Check with counsel._';

    function toMarkdown(report, opts) {
      const o = opts || {};
      const lang = o.lang || 'en';
      const r = safeReport(report);
      const s = summarize(r);
      const ctx = { minor: !!o.minor, platform: !!o.platform, country: o.country || '' };
      const L = [];
      const label = oneLine(o.label) || 'Pasted HTML';
      const lv = Math.max(1, Math.min(4, o.level || 1));
      const h = function (n) { return '#'.repeat(lv + n - 1) + ' '; };
      L.push(h(1) + 'Veto Scan: ' + mdEsc(label));
      L.push('');
      const meta = [];
      if (o.date) meta.push('Scanned ' + o.date);
      meta.push('engine ' + mdEsc(r.engine));
      if (r.ms != null) meta.push(r.ms.toFixed(1) + ' ms');
      if (o.bytes != null) meta.push(Math.max(1, Math.round(o.bytes / 1024)) + ' KB of HTML');
      if (ctx.minor) meta.push('audience includes children');
      if (ctx.platform) meta.push('online platform');
      L.push('_' + meta.join(' · ') + '. Not legal advice._');
      L.push('');
      L.push('**' + LEVEL_LABEL[s.level] + '** (pressure score ' + s.score + '/100' + (s.stacked ? ', stacked pressure' : '') + '). ' +
        s.findings + ' finding' + (s.findings === 1 ? '' : 's') + ', ' + s.truthGaps + ' truth gap' + (s.truthGaps === 1 ? '' : 's') + '. ' +
        'A person using Veto would see ' + ACTION_LABEL[s.action] + (s.action === 'pause' && s.pauseSeconds ? ' (' + s.pauseSeconds + ' s)' : '') + '.');
      L.push('');
      if (s.findings || s.truthGaps) {
        const fair = fairByDesign(r, ctx);
        if (fair.fixes.length) {
          L.push('**Fix first** (impact for effort):');
          L.push('');
          fair.fixes.forEach(function (fx, i) {
            L.push((i + 1) + '. ' + mdEsc(fx.fix) + ' _(' + fx.effortLabel.toLowerCase() + ', removes ' + fx.items.length + ' item' + (fx.items.length === 1 ? '' : 's') + ')_');
          });
          L.push('');
        }
      }
      if (foreign(report)) { L.push('**Partly read.** ' + FOREIGN_NOTE); L.push(''); }
      if (!s.findings && !s.truthGaps) {
        L.push('No dark pattern found on this page. A clean scan is not a compliance certificate: Veto reads the HTML you gave it, not your back end, your emails or your other pages.');
        L.push('');
      }
      if (s.findings) {
        L.push('| Stake | Findings |');
        L.push('|---|---:|');
        STAKES.forEach(function (st) { if (s.counts[st]) L.push('| ' + STAKE_LABEL[st] + ' | ' + s.counts[st] + ' |'); });
        L.push('');
        const groups = groupByStake(r.findings);
        let n = 0;
        STAKES.forEach(function (st) {
          if (!groups[st].length) return;
          L.push(h(2) + STAKE_LABEL[st]);
          L.push('');
          groups[st].forEach(function (f) {
            n++;
            L.push(h(3) + n + '. ' + mdEsc(pick(f.title, lang) || f.code) + ' (' + mdEsc(f.pattern) + ', severity ' + (SEVERITY_LABEL[f.severity] || f.severity) + ')');
            L.push('');
            const ex = pick(f.explain, lang); if (ex) { L.push(mdEsc(ex)); L.push(''); }
            (f.evidence || []).slice(0, 4).forEach(function (q) { L.push(mdQuote(q)); L.push(''); });
            L.push('**May conflict with:**');
            L.push('');
            rulesFor(f, ctx).forEach(function (ru) {
              const stw = String(ru.what || '').toLowerCase().indexOf(STATUS_LABEL[ru.status].toLowerCase()) >= 0 ? '' : ' (' + STATUS_LABEL[ru.status] + ')';
              L.push('- ' + mdEsc(ruleCite(ru)) + stw + '. ' + mdEsc(ru.what) + (ru.note && ru.id !== 'ucpd_a1_28' ? ' ' + mdEsc(ru.note) : '') + (ru.url ? ' <' + ru.url + '>' : ''));
            });
            L.push('');
            L.push('- [ ] **Fix:** ' + mdEsc(fixFor(f, ctx)));
            L.push('');
          });
        });
      }
      if (s.truthGaps) {
        L.push(h(2) + 'Truth gaps: the page says one thing, the fine print another');
        L.push('');
        r.truthGaps.forEach(function (g, i) {
          L.push(h(3) + (i + 1) + '. ' + mdEsc(GAP_LABEL[g.kind] || g.kind));
          L.push('');
          if (g.claim) { L.push('Page:'); L.push(''); L.push(mdQuote(g.claim)); L.push(''); }
          if (g.fact) { L.push('Fine print:'); L.push(''); L.push(mdQuote(g.fact)); L.push(''); }
          const ex = pick(g.explain, lang); if (ex) { L.push(mdEsc(ex)); L.push(''); }
          L.push('**May conflict with:** ' + gapRulesFor(g, ctx).map(function (ru) { return mdEsc(ruleCite(ru)) + (ru.url ? ' <' + ru.url + '>' : ''); }).join('; '));
          L.push('');
          L.push('- [ ] **Fix:** ' + mdEsc(gapFixFor(g)));
          L.push('');
        });
      }
      if (r.commitment) {
        L.push(h(2) + 'Commitment disclosure');
        L.push('');
        L.push('| What a customer commits to | Found | Quote |');
        L.push('|---|---|---|');
        COMMIT_FIELDS.forEach(function (cf) {
          const v = r.commitment[cf[0]];
          if (v) L.push('| ' + cf[1] + ' | ' + mdEsc(commitValue(cf[0], v)) + ' | ' + mdEsc(v.quote) + ' |');
          else L.push('| ' + cf[1] + ' | not found | |');
        });
        L.push('');
      }
      const stk = stackedLine(r, lang);
      if (stk) { L.push('**Several tricks at once.** ' + mdEsc(stk)); L.push(''); }
      if (r.minimumCost && r.minimumCost.line) { L.push('**' + mdEsc(pick(r.minimumCost.line, lang)) + '**'); L.push(''); }
      if (r.trueCost && r.trueCost.spend) {
        const tc = r.trueCost;
        L.push(h(2) + 'True cost');
        L.push('');
        L.push(mdEsc(trueCostLine(tc)));
        L.push('');
      }
      if (!r.quotesVerified) { L.push('**Warning:** the engine could not verify every quote verbatim. Check the quotes by hand.'); L.push(''); }
      if (o.footer !== false) { L.push('---'); L.push(FOOTER); }
      return L.join('\n');
    }

    // The tricks that stack at the moment of paying, by name. A summary of findings already listed, not one more.
    function stackedLine(r, lang) {
      const st = r.stacked;
      if (!st || !Array.isArray(st.codes) || st.codes.length < 2) return '';
      const names = [];
      st.codes.forEach(function (c) {
        const f = r.findings.find(function (x) { return x.code === c; });
        const n = f ? pick(f.title, lang) : c;
        if (n && names.indexOf(n) < 0) names.push(n);
      });
      const list = names.length < 2 ? names.join('') : names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1];
      return list + ' all sit around the moment of paying. This sums up findings listed here; it is not counted as one more.';
    }
    function trueCostLine(tc) {
      const u = tc.unit || 'units';
      const n = function (x) { return typeof x === 'number' ? x.toLocaleString('en') : String(x == null ? '' : x); };
      const units = tc.item && tc.item.units;
      const what = tc.item && tc.item.name ? tc.item.name + ' (' + n(units) + ' ' + u + ')' : n(units) + ' ' + u;
      // The engine says "approx" when it could not check every mix of packs: then this is "about", never "the cheapest".
      let t = tc.covered ? 'To get ' + what + ' you need to buy nothing: your balance already covers it.'
        : 'To get ' + what + ', ' + (tc.approx ? 'a good way (not checked against every mix of packs, so a cheaper one may exist) costs about ' : 'the cheapest way costs ') + moneyStr(tc.spend) +
        (tc.leftoverUnits ? ' and leaves ' + n(tc.leftoverUnits) + ' ' + u + ' unused (worth ' + moneyStr(tc.leftoverValue) + ')' : '') + '.';
      const pk = tc.picked;
      // only a pack that covers the item and costs more is an "alternative that costs more"; one that falls short is said apart
      if (pk && pk.covers && !pk.cheapest && typeof pk.price === 'number' && pk.overpay && typeof pk.overpay.amount === 'number' && pk.overpay.amount > 0) {
        t += ' The pack the page selects for you (' + n(pk.units) + ' ' + u + ', ' + moneyStr({ amount: pk.price, currency: pk.currency || (tc.spend && tc.spend.currency) || 'EUR' }) + ')' +
          (typeof pk.leftoverUnits === 'number' ? ' leaves ' + n(pk.leftoverUnits) + ' unused' : '') +
          ' and costs ' + moneyStr(pk.overpay) + ' more' + (tc.approx ? ' than the way above' : '') + '.';
      } else if (pk && pk.covers === false && typeof pk.price === 'number') {
        t += ' The pack the page selects for you (' + n(pk.units) + ' ' + u + ', ' + moneyStr({ amount: pk.price, currency: pk.currency || (tc.spend && tc.spend.currency) || 'EUR' }) + ') does not cover it.';
      }
      return t;
    }

    /* ---- Fair by design: a score per stake and the fixes to do first ---- */
    // Effort: 1 = wording (change the words), 2 = design (change the page or its defaults),
    // 3 = process (change how the service works: systems, pricing, support).
    const EFFORT = {
      fake_urgency: 1, countdown: 2, false_scarcity: 1, social_pressure: 1, preticked_addon: 1, drip_pricing: 2, hidden_fee: 2,
      asymmetric_choice: 2, buried_reject: 2, data_grab: 2, confirmshaming: 1, no_opt_out_loop: 2, streak_pressure: 2, autoplay: 1,
      virtual_currency: 2, odd_bundles: 3, cancel_friction: 3, contact_gated: 1, hidden_bot: 1, stacked_pressure: 2
    };
    const GAP_EFFORT = { min_term: 1, cancel_fee: 1, auto_renew: 1, notice_period: 1, free_trial_converts: 1, cancel_channel: 3, hidden_fee: 1, price_change: 1, billed_upfront: 1 };
    const EFFORT_LABEL = { 1: 'Wording', 2: 'Design', 3: 'Process' };
    const EFFORT_HINT = { 1: 'change the words on the page', 2: 'change the page layout or its defaults', 3: 'change how the service works' };
    const SCAM_CODES = { payment_pressure: 1, impersonation: 1, secrecy_request: 1, scam_signs: 1 };
    const PENALTY = { 1: 5, 2: 15, 3: 30 };
    const GAP_PENALTY = 30;
    const FAIR_METHOD = 'Each stake starts at 100. Every finding on that stake takes off 30 (high), 15 (medium) or 5 (low); every truth gap takes off 30 from money. Floor 0. Fixes are ranked by impact (the severity they remove, a truth gap counts as high) divided by effort (wording 1, design 2, process 3).';

    function fairByDesign(report, ctx) {
      const r = safeReport(report);
      const stakes = {};
      STAKES.forEach(function (st) { stakes[st] = { score: 100, findings: 0, gaps: 0 }; });
      let scam = false;
      r.findings.forEach(function (f) {
        if (SCAM_CODES[f.code]) scam = true;
        const st = stakes[f.stake] ? f.stake : 'money';
        stakes[st].findings++;
        stakes[st].score -= PENALTY[f.severity] || 5;
      });
      r.truthGaps.forEach(function () { stakes.money.gaps++; stakes.money.score -= GAP_PENALTY; });
      STAKES.forEach(function (st) { stakes[st].score = Math.max(0, stakes[st].score); });
      let lowest = null;
      STAKES.forEach(function (st) { if (lowest === null || stakes[st].score < stakes[lowest].score) lowest = st; });

      const groups = {};
      const addFix = function (text, effort, impact, item) {
        const g = groups[text] || (groups[text] = { fix: text, effort: 0, impact: 0, items: [] });
        g.effort = Math.max(g.effort, effort);
        g.impact += impact;
        g.items.push(item);
      };
      r.findings.forEach(function (f) {
        if (SCAM_CODES[f.code]) return;
        addFix(fixFor(f, ctx), EFFORT[f.code] || 2, f.severity || 1, { type: 'finding', code: f.code, pattern: f.pattern, stake: f.stake, severity: f.severity || 1, title: f.title });
      });
      r.truthGaps.forEach(function (g) {
        addFix(gapFixFor(g), GAP_EFFORT[g.kind] || 1, 3, { type: 'gap', code: g.kind, stake: 'money', severity: 3, title: GAP_LABEL[g.kind] || g.kind });
      });
      const all = Object.keys(groups).map(function (k) { const g = groups[k]; g.ratio = g.impact / g.effort; g.effortLabel = EFFORT_LABEL[g.effort]; g.effortHint = EFFORT_HINT[g.effort]; return g; });
      all.sort(function (a, b) { return b.ratio - a.ratio || b.impact - a.impact || a.effort - b.effort || a.fix.localeCompare(b.fix); });
      return { stakes: stakes, lowest: lowest, clean: !r.findings.length && !r.truthGaps.length, scam: scam, fixes: all.slice(0, 3), totalFixes: all.length, method: FAIR_METHOD };
    }

    // A page is read with its authoring marks (data-veto-*) only while it is the untouched built-in example the view generated itself.
    // `armed` is the view's flag (set when the example was loaded, cleared by any typing, paste, file or Clear); the text comparison is a second lock.
    function trustedScene(armed, sceneHtml, currentHtml) { return armed === true && typeof sceneHtml === 'string' && sceneHtml !== '' && currentHtml === sceneHtml; }

    return {
      trustedScene: trustedScene, EFFORT: EFFORT, GAP_EFFORT: GAP_EFFORT, EFFORT_LABEL: EFFORT_LABEL, fairByDesign: fairByDesign,
      VERSION: VERSION, FOOTER: FOOTER, RULES: RULES, STATUS_LABEL: STATUS_LABEL, CODE_RULES: CODE_RULES, GAP_RULES: GAP_RULES, NATIONAL: NATIONAL, UNREADABLE: UNREADABLE, COPY_HINT: COPY_HINT, hintFor: hintFor, foreign: foreign, FOREIGN_NOTE: FOREIGN_NOTE, DIRECTIVE_NOTE: DIRECTIVE_NOTE, unreadable: unreadable, FIXES: FIXES, GAP_FIXES: GAP_FIXES,
      GAP_LABEL: GAP_LABEL, STAKES: STAKES, STAKE_LABEL: STAKE_LABEL, SEVERITY_LABEL: SEVERITY_LABEL, LEVEL_LABEL: LEVEL_LABEL,
      ACTION_LABEL: ACTION_LABEL, COMMIT_FIELDS: COMMIT_FIELDS, FAIL_ON: FAIL_ON,
      scamDesk: scamDesk, pick: pick, commitValue: commitValue, stackedLine: stackedLine, trueCostLine: trueCostLine, rulesFor: rulesFor, gapRulesFor: gapRulesFor, fixFor: fixFor, gapFixFor: gapFixFor, ruleCite: ruleCite,
      groupByStake: groupByStake, summarize: summarize, meetsThreshold: meetsThreshold, toMarkdown: toMarkdown, safeReport: safeReport
    };
  })();

  if (typeof module === 'object' && module && module.exports) { module.exports = kit; return; }

  /* ------------------------------------------------------------------ */
  /* The browser view                                                   */
  /* ------------------------------------------------------------------ */
  const V = root.Veto = root.Veto || {};
  // a quote from the page in its own wording, with an English gloss when the table has one (app/gloss.js)
  function gq(text, cls) { return V.gloss ? V.gloss.block(text, '', cls || 'q') : '<span class="' + (cls || 'q') + '">' + esc(text) + '</span>'; }
  V.scanKit = kit;

  // Only the layout the design system (assets/veto.css) cannot express. DESIGN.md v2.
  const CSS = `
.vs .vs-side{grid-template-columns:minmax(0,1fr) minmax(0,2.75fr);gap:32px 40px;padding-top:20px}
@media(max-width:860px){.vs .vs-side{grid-template-columns:minmax(0,1fr)}}
.vs span.lbl{font-size:15px;font-weight:600}
.vs .vs-in textarea{min-height:240px;resize:vertical}
.vs .vs-in .field{margin-bottom:18px}
.vs .vs-hint{font-size:14px;color:var(--mute);margin:-12px 0 18px}
.vs .vs-file{position:relative;display:inline-flex;align-items:center;min-height:44px;color:var(--act);text-decoration:underline;text-underline-offset:3px;cursor:pointer}
.vs .vs-file input{position:absolute;inset:0;opacity:0;width:100%;cursor:pointer}
.vs .vs-file:focus-within{outline:3px solid var(--act);outline-offset:2px}
.vs .vs-status{min-height:1.5em;margin:10px 0 0;font-variant-numeric:tabular-nums}
.vs .vs-opts .choice{margin-left:10px}
.vs .vs-tabs{margin:0 0 22px;border-bottom:1px solid var(--rule);display:flex}
.vs .vs-tabs button{margin-bottom:-1px}
.vs .vs-sum{font-size:19px;line-height:1.45;margin:0 0 4px;max-width:none}
.vs .vs-sum b{font-weight:700}
.vs .vs-ft{margin-top:18px}
.vs .vs-ft td{font-size:15px}
.vs .vs-ft td.st{white-space:nowrap}
.vs .vs-ft .sev{display:block;font-size:14px;color:var(--mute)}
.vs .vs-ft .sev.high{color:var(--find)}
.vs .vs-ft .t{font-weight:600}
.vs .vs-ft .q{display:block}
.vs .vs-ft .q+.q,.vs .vs-ft .w+.q{margin-top:6px}
.vs .vs-ft .w{display:block;font-size:14px;color:var(--mute)}
.vs .vs-ft .ru{display:block}
.vs .vs-ft th,.vs .vs-ft td{padding-right:12px}
@media(min-width:641px){.vs .vs-ft th:nth-child(1){width:4.8em}.vs .vs-ft th:nth-child(2){width:8em}.vs .vs-ft th:nth-child(4){width:8.6em}.vs .vs-ft th:nth-child(5){width:11.5em}}
.vs .vs-fix{display:flex;gap:8px;align-items:flex-start;cursor:pointer}
.vs .vs-fix input{margin:3px 0 0;flex:none}
.vs .vs-fix.done span{text-decoration:line-through;color:var(--mute)}
.vs .vs-sub{margin-top:30px}
.vs .vs-sub>h3{margin-bottom:8px}
.vs .vs-fixes{margin:0;padding-left:1.4em}
.vs .vs-fixes li{margin-bottom:10px}
.vs .vs-fixes p{margin:0}
.vs .vs-end{margin-top:24px;border-top:1px solid var(--rule);padding-top:8px}
.vs .vs-end textarea{min-height:200px;margin-top:8px}
.vs .vs-labelwrap{margin:18px 0 8px}
.vs .vs-code textarea{min-height:170px;margin-top:6px}
.vs .vs-code h3{margin:14px 0 0;font-size:16px}
.vs .vs-mm{margin-top:14px}
.vs .vs-mm li p{margin:2px 0 0}
.vs pre{white-space:pre}
.vs .vs-cli h3{margin:20px 0 4px;font-size:17px}
.vs .vs-plans td:first-child{font-weight:600}
.vs .vs-plans ul{margin:0;padding-left:1.1em}
.vs .vs-map td:first-child{white-space:nowrap;font-weight:600}
.vs .vs-map .ru{display:block}
.vs .vs-map a{color:inherit;text-decoration-color:var(--mute)}
`;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  }
  function fmtBytes(n) { return n < 1024 ? n + ' B' : (n / 1024).toFixed(n < 10240 ? 1 : 0) + ' KB'; }
  function fmtMs(ms) { return ms < 10 ? ms.toFixed(2) : ms.toFixed(1); }

  const CLI_USAGE = [
    '# scan one page, a folder, or both (recurses, skips node_modules and dot folders)',
    'node cli/veto-scan.mjs ./dist',
    '',
    '# Markdown for a pull-request summary, Dutch finding texts',
    'node cli/veto-scan.mjs ./dist --format md --lang nl > veto-report.md',
    '',
    '# fail the build (exit code 1) when any page reaches high pressure',
    'node cli/veto-scan.mjs ./dist --fail-on high',
    '',
    '# online platform (adds DSA Art. 25) and, if you want them, one country\'s national articles',
    'node cli/veto-scan.mjs ./dist --platform --country BE',
    '',
    '# exit codes: 0 below threshold, 1 threshold reached or a label does not match,',
    '# 2 usage error, or a page could not be scanned or read, 3 label not fully confirmed'
  ].join('\n');

  const REPO = 'https://github.com/SamimShafayiUCLL/veto-231';
  const PINNED = '0bc99c21be8d3afd6bcf321da8271f2844be9b67';
  const CI_EXAMPLE = [
    'name: veto-scan',
    'on: pull_request',
    'permissions:',
    '  contents: read',
    'jobs:',
    '  scan:',
    '    runs-on: ubuntu-latest',
    '    steps:',
    '      - uses: actions/checkout@v4',
    '      - uses: actions/setup-node@v4',
    '        with:',
    '          node-version: 24',
    '      - run: npm ci && npm run build      # your own build, producing ./dist',
    '      - name: Fetch Veto',
    '        id: veto',
    '        env:',
    '          VETO_COMMIT: ' + PINNED,
    '        run: |',
    '          dir="$RUNNER_TEMP/veto"',
    '          git init -q "$dir"',
    '          git -C "$dir" fetch -q --depth 1 ' + REPO + '.git "$VETO_COMMIT" && git -C "$dir" checkout -q FETCH_HEAD && test -f "$dir/cli/veto-scan.mjs" ||',
    '            { echo "::error::Veto could not be fetched, so no page was scanned. This is a setup failure, not a finding."; exit 2; }',
    '          echo "VETO=$dir/cli/veto-scan.mjs" >> "$GITHUB_ENV"',
    '      - name: Veto scan',
    '        run: node "$VETO" ./dist --fail-on high',
    '      - name: Report in the job summary',
    "        if: always() && steps.veto.outcome == 'success'",
    '        run: node "$VETO" ./dist --format md >> "$GITHUB_STEP_SUMMARY"'
  ].join('\n');

  // National articles are cited only for a country chosen in the settings, never for the one read from the device.
  function pickedCountry(s) { return s && s.country && s.country !== 'auto' ? s.country : ''; }

  function mount(el, app) {
    const settings = (app && app.settings) || {};
    const state = {
      html: '', label: '', lang: ['en', 'nl', 'fr', 'de'].indexOf(settings.lang) >= 0 ? settings.lang : 'en',
      minor: !!settings.minor, platform: false, country: pickedCountry(settings), report: null, snapshot: null, error: '', unreadable: '', bytes: 0, totalMs: 0, at: '', done: {},
      tab: 'report', business: '', labelOut: null, verifyRan: false
    };
    const scenes = ((app && app.scenes) || V.scenes || []).slice().sort(function (a, b) {
      return (a.kind === 'control') - (b.kind === 'control') || String(a.name).localeCompare(String(b.name));
    });
    const engineReady = typeof V.analyze === 'function' && typeof V.htmlToSnapshot === 'function';
    const langChoice = function (id, labelId) {
      return `<div class="choice" role="group" aria-labelledby="${labelId}" id="${id}">${['en', 'nl', 'fr', 'de'].map(function (l) {
        return `<button type="button" data-lang="${l}" aria-pressed="${l === state.lang}">${l.toUpperCase()}</button>`;
      }).join('')}</div>`;
    };

    el.innerHTML = `<div class="vs">
<style>${CSS}</style>
<div class="wrap">
<header class="page-head">
  <h1 data-view-heading tabindex="-1">Scan a page for pressure tricks and the EU rules they may touch</h1>
  <p class="lede">Paste a page’s HTML. Veto quotes each trick, names the EU rule it may touch and says what to change.</p>
</header>
<section class="sec side vs-side" aria-label="Scan a page">
  <form class="vs-in" novalidate aria-labelledby="vs-in-h">
    <h2 id="vs-in-h" class="sr">Page to scan</h2>
    <div class="field">
      <label class="lbl" for="vs-example">Start from an example page</label>
      <select id="vs-example">
        <option value="">${scenes.length ? 'Choose a fictional site' : 'No example pages loaded'}</option>
        ${scenes.map(function (s, i) { return `<option value="${i}">${esc(s.name)} (${s.kind === 'control' ? 'no tricks, for comparison' : 'contains tricks'}, ${esc(String(s.lang || 'en').toUpperCase())})</option>`; }).join('')}
      </select>
      <div><button type="button" class="btn secondary small" id="vs-load" ${scenes.length ? '' : 'disabled'}>Load example</button></div>
    </div>
    <div class="field">
      <label class="lbl" for="vs-url">Page name or URL <span class="small">(optional: a label only, never fetched)</span></label>
      <input type="text" id="vs-url" autocomplete="off" spellcheck="false" placeholder="https://shop.yourbrand.example/checkout">
    </div>
    <div class="field">
      <label class="lbl" for="vs-html">Page HTML <span class="small">(read here, never sent or stored)</span></label>
      <textarea id="vs-html" class="code" spellcheck="false" autocomplete="off" placeholder="Paste the HTML of one page, with the fine print it links to if you can."></textarea>
    </div>
    <div class="row">
      <button type="submit" class="btn" id="vs-run">Scan</button>
      <label class="vs-file">Open an .html file<input type="file" id="vs-file" accept=".html,.htm,text/html" aria-label="Open a local .html file"></label>
      <button type="button" class="link" id="vs-clear">Clear</button>
    </div>
    <p class="vs-status small" id="vs-status" data-veto-ignore role="status" aria-live="polite"></p>
    <details class="vs-opts" data-veto-ignore>
      <summary>Options</summary>
      <label class="check"><input type="checkbox" id="vs-minor" ${state.minor ? 'checked' : ''}> The audience includes children</label>
      <label class="check"><input type="checkbox" id="vs-platform"> This page is part of an online platform (marketplace, social network, app store), so the Digital Services Act applies</label>
      <div class="row" style="gap:0"><span class="small" id="vs-lang-l">Finding texts in</span>${langChoice('vs-lang', 'vs-lang-l')}</div>
    </details>
  </form>
  <div class="vs-out" id="vs-out" data-veto-ignore tabindex="-1" aria-labelledby="vs-out-h">
    <h2 id="vs-out-h" class="sr">Scan report</h2>
    <div class="choice vs-tabs" role="group" aria-label="Show">
      <button type="button" id="vs-t-report" data-tab="report" aria-controls="vs-p-report" aria-pressed="true">Report</button>
      <button type="button" id="vs-t-label" data-tab="label" aria-controls="vs-p-label" aria-pressed="false">Commitment Label</button>
      <button type="button" id="vs-t-verify" data-tab="verify" aria-controls="vs-p-verify" aria-pressed="false">Verify a label</button>
    </div>
    <div id="vs-p-report" role="region" aria-labelledby="vs-t-report">
      <div id="vs-report" data-veto-example></div>
      <div id="vs-fair"></div>
      <div id="vs-end"></div>
    </div>
    <div id="vs-p-label" role="region" aria-labelledby="vs-t-label" hidden>
      <p>A nutrition label for commitments: price, term, notice, fees, renewal, how to cancel and who to call, each with the sentence it comes from.</p>
      <div class="row" style="align-items:end;gap:12px 28px">
        <div class="field" style="flex:1 1 14em;margin:0"><label class="lbl" for="vs-biz">Business name on the label</label>
          <input type="text" id="vs-biz" autocomplete="organization" spellcheck="false" placeholder="Your brand"></div>
        <div><span class="lbl" id="vs-llang-l" style="display:block">Label language</span>${langChoice('vs-llang', 'vs-llang-l')}</div>
      </div>
      <div id="vs-lab-card" data-veto-example></div>
      <details id="vs-lab-code" class="vs-code" hidden>
        <summary>The JSON and HTML to publish</summary>
        <p class="small">Publish the JSON at <code>/.well-known/veto-label.json</code> so an AI agent can read your commitments; put the card next to your sign-up button. The CLI writes both: <code>node cli/veto-scan.mjs page.html --label</code>.</p>
        <h3>JSON <button type="button" class="link" data-lcopy="json">Copy JSON</button></h3>
        <label class="sr" for="vs-lab-json">Label as JSON</label>
        <textarea id="vs-lab-json" class="code" readonly spellcheck="false"></textarea>
        <h3>HTML card <button type="button" class="link" data-lcopy="html">Copy HTML</button></h3>
        <label class="sr" for="vs-lab-html">Label as HTML</label>
        <textarea id="vs-lab-html" class="code" readonly spellcheck="false"></textarea>
      </details>
      <p class="small" id="vs-lab-status" role="status" aria-live="polite"></p>
      <p class="src">Made from what Veto could read in this HTML. A warning means the page and its fine print disagree: fix the page, not the label.</p>
    </div>
    <div id="vs-p-verify" role="region" aria-labelledby="vs-t-verify" hidden>
      <p>Paste the label a site publishes. Veto checks every line against the page you scanned, so a label that says “cancel online” over terms that say “by phone only” is caught.</p>
      <div class="field">
        <label class="lbl" for="vs-vl">Published label (JSON)</label>
        <textarea id="vs-vl" class="code" spellcheck="false" autocomplete="off" placeholder='{ "schema": "veto-commitment-label/0.1", ... }'></textarea>
      </div>
      <div class="row">
        <button type="button" class="btn" id="vs-vl-run">Check against this page</button>
        <button type="button" class="link" id="vs-vl-demo">Load a label written from the ad copy</button>
      </div>
      <p class="src">The example is made up: it copies the page’s headline promise instead of its terms. The CLI does the same check with <code>--verify-label label.json</code>.</p>
      <div id="vs-vl-out" role="status" aria-live="polite" data-veto-example></div>
    </div>
  </div>
</section>
<section class="sec" aria-labelledby="vs-cli-h">
  <h2 id="vs-cli-h">Run the same check in your build</h2>
  <p>A command-line tool with no dependencies, offline on your CI runner. It can fail a pull request when a page crosses a threshold. The code is in the <a href="${REPO}" target="_blank" rel="noopener noreferrer">public repository</a>.</p>
  <details class="vs-cli">
    <summary>Command line and GitHub Actions example</summary>
    <h3>Command line <button type="button" class="link" data-copy="cli">Copy</button></h3>
    <pre id="vs-cli" tabindex="0"><code>${esc(CLI_USAGE)}</code></pre>
    <h3>GitHub Actions <button type="button" class="link" data-copy="ci">Copy</button></h3>
    <pre id="vs-ci" tabindex="0"><code>${esc(CI_EXAMPLE)}</code></pre>
    <p class="small">Thresholds: <code>--fail-on flag</code> fails on any finding or truth gap, <code>pause</code> when a person would get a pause before paying, <code>high</code> when the pressure level is high. Output: <code>--format text|json|md</code>. Finding texts: <code>--lang en|nl|fr|de</code>. Online platform (DSA Art. 25): <code>--platform</code>. Exit codes: 0 threshold not reached, 1 threshold reached or label mismatch, 2 usage error or a page not scanned or not readable, 3 label not fully confirmed. All options are in <code>cli/README.md</code>.</p>
  </details>
  <p class="small" id="vs-copy-status" role="status" aria-live="polite"></p>
</section>
<section class="sec" aria-labelledby="vs-plans-h">
  <h2 id="vs-plans-h">Free for people. Companies and regulators would pay.</h2>
  <p>Indicative: no prices set, no paying customers yet. Same engine in every plan, on your own machine.</p>
  <p data-veto-ignore>Why now: on 17 December 2026 the European Commission fined a very large online platform €1.91 billion under the Digital Services Act for addictive design (endless feeds, autoplay, highly personalised feeds) and its harm to minors and vulnerable adults. Regulators now act on design itself, not only on prices. <span class="small">Source: European Commission press release, 17 Dec 2026.</span></p>
  <div class="scroll"><table class="stack vs-plans">
    <caption class="sr">Indicative plans</caption>
    <thead><tr><th scope="col">Who</th><th scope="col">Price (indicative)</th><th scope="col">What it includes</th></tr></thead>
    <tbody>
      <tr><td data-l="Who">People and non-profits<span class="small" style="display:block;font-weight:400">Schools, youth workers, consumer groups</span></td><td data-l="Price">Free</td>
        <td data-l="Includes">The extension and this web app, Veto Scan and the CLI for your own pages, the Commitment Label, Learn mode for classes.</td></tr>
      <tr><td data-l="Who">Companies</td><td data-l="Price">Per domain, monthly</td>
        <td data-l="Includes">The CLI in your build, a Commitment Label on every build, Markdown reports with rules and fixes. <span class="small">Not built yet: an alert when your terms no longer match the label, support from a person in English, Dutch, French and German.</span></td></tr>
      <tr><td data-l="Who">Regulators and consumer bodies</td><td data-l="Price">Sweep licence, yearly</td>
        <td data-l="Includes">The same rules on many sites, quote by quote; sector totals without brand names, like our audit of 51 sites; published labels checked against live pages. <span class="small">Not built yet: repeat sweeps compared over time.</span></td></tr>
    </tbody>
  </table></div>
</section>
<section class="sec" data-veto-ignore aria-labelledby="vs-map-h">
  <h2 id="vs-map-h">Each pattern points to the rules it may conflict with</h2>
  <p>Whether it does depends on facts a scanner cannot see, such as whether a timer is real. Not legal advice.</p>
  <p class="small">${esc(kit.DIRECTIVE_NOTE)} National articles are added when you choose a country in the settings.</p>
  <details class="vs-cli"><summary>Show the rule map</summary><div class="scroll" id="vs-map">${mapTable()}</div>
  <p class="src">Links open the official texts on EUR-Lex, the EDPB and the European Commission sites.</p></details>
</section>
</div>
</div>`;

    const $ = function (sel) { return el.querySelector(sel); };
    const ta = $('#vs-html'), urlIn = $('#vs-url'), out = $('#vs-report'), status = $('#vs-status'), panel = $('#vs-p-report');
    let timer = 0, disposed = false;

    // One status note per rule. A label that already says "proposal" needs no "(not law yet)" after it.
    function statusWord(ru, label) {
      const words = [];
      if (ru.status !== 'law' && !(ru.status === 'upcoming' && /proposal/i.test(label || ''))) words.push(kit.STATUS_LABEL[ru.status].toLowerCase());
      if (ru.platformOnly) words.push('online platforms only');
      return words.length ? ' <span class="small">(' + esc(words.join(', ')) + ')</span>' : '';
    }
    function ruleLink(ru, text) {
      return ru.url ? `<a href="${esc(ru.url)}" target="_blank" rel="noopener noreferrer" title="${esc(ru.what)}">${esc(text)}</a>` : esc(text);
    }

    function mapTable() {
      const rows = [
        ['P1', 'Fake urgency, countdowns, scarcity', ['ucpd_a1_7', 'ucpd_6_7']],
        ['P2', 'Pre-ticked extras, fees added late', ['crd_22', 'crd_6_1_e', 'ucpd_6_7']],
        ['P3', 'Buried reject, uneven consent, guilt wording', ['gdpr_consent', 'edpb_consent', 'dsa_25']],
        ['P4', 'Virtual currency hiding the real price', ['cpc_vc', 'ucpd_6_7']],
        ['P5', 'Hard to cancel, cancel claim contradicted by fine print', ['ucpd_6_7', 'crd_6_1_op']],
        ['P6', 'Streaks, autoplay and loops without an off switch', ['dsa_25', 'dfa']],
        ['P7', 'A bot presented as a person, contact behind a login', ['ai_50', 'ecd_5']],
        ['P8', 'Several pressure cues stacked at the moment of paying', ['ucpd_8_9', 'dsa_25']]
      ];
      return `<table class="stack vs-map"><thead><tr><th scope="col">Pattern</th><th scope="col">What it looks like</th><th scope="col">May conflict with</th></tr></thead><tbody>${rows.map(function (r) {
        const nat = kit.NATIONAL[state.country];
        const ids = nat && nat.patterns[r[0]] ? r[2].concat(nat.rule) : r[2];
        return `<tr><td data-l="Pattern">${r[0]}</td><td data-l="Looks like">${esc(r[1])}</td><td data-l="Rules">${ids.map(function (id) {
          const ru = Object.assign({ id: id }, kit.RULES[id]); return `<span class="ru">${ruleLink(ru, kit.ruleCite(ru))}${statusWord(ru, kit.ruleCite(ru))}</span>`;
        }).join('')}</td></tr>`;
      }).join('')}</tbody></table>`;
    }

    function setStatus(msg) { status.textContent = msg; }

    // the person pressed a button: bring the answer into view (the report's first line, or the open tab) and focus it
    function showAnswer() {
      V.showResult(state.tab === 'report' ? out.querySelector('.vs-sum, .callout') : $('#vs-out'), { focus: true });
    }

    function runScan(announce) {
      clearTimeout(timer);
      state.html = ta.value;
      state.label = urlIn.value.trim();
      state.error = ''; state.unreadable = ''; state.addressOnly = false; state.report = null; state.snapshot = null;
      state.bytes = new Blob([state.html]).size;
      if (!state.html.trim()) {
        // only an address, and Scan was pressed: say in place that nothing is fetched
        state.addressOnly = !!(announce && state.label);
        render(); setStatus('');
        if (state.addressOnly) showAnswer();
        return;
      }
      if (!engineReady) { state.error = 'The Veto engine did not load, so this page cannot scan. Reload the page; if it persists, check that core/veto-core.js and core/veto-html.js are present.'; render(); if (announce) showAnswer(); return; }
      try {
        const t0 = performance.now();
        const url = state.label || 'pasted.html';
        // A built-in example is our own markup and carries its authoring marks; anything the person typed, pasted or loaded is imported HTML.
        const trusted = kit.trustedScene(sceneTrusted, sceneHtml, state.html);
        const snap = V.htmlToSnapshot(state.html, { url: url, title: state.label || undefined, trusted: trusted });
        const report = V.analyze(snap, { useTiny: true, context: { minor: state.minor } });
        state.totalMs = performance.now() - t0;
        state.unreadable = kit.unreadable(state.html, snap, report);
        if (state.unreadable) { render(); setStatus('This page could not be read. This is not a clear result.'); if (announce) showAnswer(); return; }
        if (typeof V.verifyQuotes === 'function') {
          try { const vq = V.verifyQuotes(report, snap); if (vq && vq.ok === false) report.quotesVerified = false; } catch (e) { /* keep engine's own flag */ }
        }
        state.snapshot = snap; state.report = report; state.at = new Date().toISOString().slice(0, 16).replace('T', ' ');
        const s = kit.summarize(report);
        render();
        setStatus('Scanned ' + fmtBytes(state.bytes) + ' in ' + fmtMs(state.totalMs) + ' ms: ' + (s.findings + s.truthGaps === 0 ? 'nothing found.' :
          s.findings + ' finding' + (s.findings === 1 ? '' : 's') + ', ' + s.truthGaps + ' truth gap' + (s.truthGaps === 1 ? '' : 's') + ', ' + kit.LEVEL_LABEL[s.level].toLowerCase() + '.'));
        if (announce) showAnswer();
      } catch (e) {
        state.error = 'Veto could not read this HTML: ' + (e && e.message ? e.message : String(e));
        render(); setStatus('Scan failed.'); if (announce) showAnswer();
      }
    }

    // Everything that replaces the input (typing, a file, an example, Clear) bumps this, so a file read that finishes late can
    // never overwrite newer input or bring back content that was just cleared.
    let inputGen = 0;
    let urlAuto = false, bizAuto = false;   // the address / business name were filled in by a file or an example, not typed
    // The untouched built-in example currently in the box. Typing, pasting, a file or Clear revoke it at once; the text comparison in runScan
    // is the second lock (a value set any other way is not the example).
    let sceneTrusted = false, sceneHtml = '';

    function scheduleScan() {
      clearTimeout(timer);
      if (ta.value.length > 1500000) {
        // The old report describes the old page: drop it now rather than leave it (and its exports) next to new text.
        state.html = ta.value; state.report = null; state.snapshot = null; state.error = ''; state.unreadable = ''; state.done = {};
        render();
        setStatus('Large page: press Scan to run.');
        return;
      }
      timer = setTimeout(function () { if (!disposed) runScan(false); }, 280);
    }

    function ruleCell(rules) {
      return rules.map(function (ru) { const c = ru.short || kit.ruleCite(ru); return `<span class="ru">${ruleLink(ru, c.length <= 20 ? c.replace(/ /g, '\u00a0') : c)}${statusWord(ru, c)}</span>`; }).join('') +
        (rules.some(function (ru) { return ru.id === 'ucpd_a1_28'; }) ? '<span class="w">Children in the audience</span>' : '');
    }

    // Long quotes are shortened in the table with a visible ellipsis; the Markdown report keeps them whole.
    function clip(t) { t = String(t || ''); return t.length > 130 ? t.slice(0, t.lastIndexOf(' ', 125) > 80 ? t.lastIndexOf(' ', 125) : 125) + ' …' : t; }
    function quoteCell(list) {
      return list.filter(function (q) { return q && q.quote; }).slice(0, 2).map(function (q) {
        const where = q.source === 'page' ? 'on the page' : 'in the ' + q.source;
        return `${gq(clip(q.quote))}<span class="w">${esc(where)}</span>`;
      }).join('');
    }

    function fixCell(key, text) {
      const done = !!state.done[key];
      return `<label class="vs-fix${done ? ' done' : ''}"><input type="checkbox" data-fix="${esc(key)}" ${done ? 'checked' : ''}><span>${esc(text)}</span></label>`;
    }

    function render() {
      if (disposed) return;
      renderReport();
      renderFair();
      renderLabel();
    }

    function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }

    function renderReport() {
      const end = $('#vs-end');
      if (state.error) {
        out.innerHTML = `<div class="callout" role="alert"><p style="margin:0">${esc(state.error)}</p></div>`;
        end.innerHTML = '';
        return;
      }
      if (state.addressOnly) {
        out.innerHTML = '<p class="verdict vs-sum">Veto does not fetch pages.</p><p>Paste the page’s HTML, or use the extension or the command line tool.</p>';
        end.innerHTML = '';
        return;
      }
      if (state.unreadable) {
        out.innerHTML = `<p class="verdict vs-sum">Not readable: Veto could not read this page.</p><p>${esc(kit.UNREADABLE[state.unreadable])}</p>${kit.hintFor(state.unreadable) ? `<p class="small">${esc(kit.hintFor(state.unreadable))}</p>` : ''}`;
        end.innerHTML = '';
        return;
      }
      if (!state.report) {
        out.innerHTML = `<p class="small">The report appears here as you type. Load an example or paste the HTML of a page.</p>${engineReady ? '' : '<p class="small">The engine has not loaded.</p>'}`;
        end.innerHTML = '';
        return;
      }
      const r = kit.safeReport(state.report), s = kit.summarize(r), lang = state.lang, ctx = { minor: state.minor, platform: state.platform, country: state.country };
      const groups = kit.groupByStake(r.findings);
      const snap = state.snapshot || {};
      const nEl = (snap.elements || []).length, nTerms = (snap.terms || []).length;
      const name = state.label || 'this page';
      const total = s.findings + s.truthGaps;
      const action = kit.ACTION_LABEL[s.action] || s.action;
      const meta = `<p class="src">Pressure score ${s.score} of 100${s.stacked ? ', several cues stacked' : ''}. ${nEl} controls and ${plural(nTerms, 'fine-print block', 'fine-print blocks')} read in ${fmtMs(state.totalMs)} ms. ` +
        (r.quotesVerified ? 'Every quote found word for word.' : '<span style="color:var(--find)">Some quotes could not be verified: check them by hand.</span>') + '</p>' +
        (kit.foreign(state.report) ? '<p><b>Partly read.</b> ' + esc(kit.FOREIGN_NOTE) + '</p>' : '');
      let html;
      if (!total) {
        html = `<p class="verdict good vs-sum">Veto checked ${esc(name)}. Nothing found.</p>${meta}
          <p class="small">A clean scan is not a compliance certificate: Veto reads the HTML you gave it, not your back end, your emails or your other pages.</p>`;
      } else {
        const money = s.counts.money + s.truthGaps;
        const biggest = kit.STAKES.map(function (st) { return [st, st === 'money' ? money : s.counts[st]]; }).sort(function (a, b) { return b[1] - a[1]; })[0];
        html = `<p class="vs-sum">Veto found <b>${plural(total, 'problem', 'problems')}</b> on ${esc(name)}, ${biggest[1] === total ? (total === 1 ? 'about ' : 'all about ') : biggest[1] + ' about '}${esc(kit.STAKE_LABEL[biggest[0]].toLowerCase())}; a customer using Veto would get ${esc(action)}${s.action === 'pause' && s.pauseSeconds ? ' (' + s.pauseSeconds + ' s)' : ''}.</p>${meta}`;
        let rows = '', n = 0;
        kit.STAKES.forEach(function (st) {
          groups[st].forEach(function (f) {
            n++;
            const sev = f.severity || 1;
            rows += `<tr><td class="st" data-l="Stake">${esc(kit.STAKE_LABEL[st])}<span class="sev${sev >= 3 ? ' high' : ''}">${esc(kit.SEVERITY_LABEL[sev] || sev)}</span></td>
              <td data-l="Finding"><span class="t">${esc(kit.pick(f.title, lang) || f.code)}</span></td>
              <td data-l="Quote">${quoteCell(f.evidence || [])}</td>
              <td data-l="May conflict with">${ruleCell(kit.rulesFor(f, ctx))}</td>
              <td data-l="Fix">${fixCell('f' + n + ':' + f.code, kit.fixFor(f, ctx))}</td></tr>`;
          });
        });
        r.truthGaps.forEach(function (g, i) {
          rows += `<tr><td class="st" data-l="Stake">Money<span class="sev high">contradiction</span></td>
            <td data-l="Finding"><span class="t">${esc(kit.GAP_LABEL[g.kind] || g.kind)}</span><span class="w">The page and the fine print disagree.</span></td>
            <td data-l="Quote">${g.claim && g.claim.quote ? `<span class="w">Page:</span>${gq(clip(g.claim.quote))}` : ''}${g.fact && g.fact.quote ? `<span class="w">Fine print:</span>${gq(clip(g.fact.quote))}` : ''}</td>
            <td data-l="May conflict with">${ruleCell(kit.gapRulesFor(g, ctx))}</td>
            <td data-l="Fix">${fixCell('g' + i + ':' + g.kind, kit.gapFixFor(g))}</td></tr>`;
        });
        html += `<table class="stack vs-ft"><caption class="sr">Findings, with the quote, the rules they may conflict with and a fix</caption>
          <thead><tr><th scope="col">Stake</th><th scope="col">Finding</th><th scope="col">Quote</th><th scope="col">May conflict with</th><th scope="col">Fix</th></tr></thead><tbody>${rows}</tbody></table>`;
      }

      const stk = kit.stackedLine(r, lang);
      if (stk) html += `<p style="margin-top:18px"><b>Several tricks at once.</b> ${esc(stk)}</p>`;
      if (r.minimumCost && r.minimumCost.line) html += `<p style="margin-top:18px"><b>${esc(kit.pick(r.minimumCost.line, lang))}</b></p>`;
      if (r.trueCost && r.trueCost.spend) html += `<p style="margin-top:18px">True cost: ${esc(kit.trueCostLine(r.trueCost))}</p>`;

      if (r.commitment) {
        html += `<details style="margin-top:18px"><summary>What a customer commits to</summary>
          <p class="small">As Veto could find it on the page and in the fine print. “Not found” is not a finding by itself.</p>
          <table class="stack"><thead><tr><th scope="col">Item</th><th scope="col">Found</th><th scope="col">Quote</th></tr></thead><tbody>${kit.COMMIT_FIELDS.map(function (cf) {
            const v = r.commitment[cf[0]];
            return `<tr><td data-l="Item">${cf[1]}</td><td data-l="Found">${v ? esc(kit.commitValue(cf[0], v)) : '<span class="small">not found</span>'}</td><td data-l="Quote">${v && v.quote ? gq(v.quote) : ''}</td></tr>`;
          }).join('')}</tbody></table></details>`;
      }
      out.innerHTML = html;

      end.innerHTML = `<div class="row" style="gap:4px 20px">
          <button type="button" class="link" id="vs-copy">Copy as Markdown</button>
          <span class="small" id="vs-md-status" role="status" aria-live="polite"></span>
        </div>
        <details id="vs-md-d"><summary>Show the Markdown</summary>
          <label class="sr" for="vs-md">Report as Markdown</label>
          <textarea id="vs-md" class="code" readonly spellcheck="false"></textarea>
        </details>
        <p class="src">Not legal advice. Veto points to rules a finding may conflict with; whether it does depends on facts outside the HTML. ${esc(kit.DIRECTIVE_NOTE)}</p>`;
      const md = $('#vs-md'); if (md) md.value = markdown();
    }

    /* ---- Fair by design: the three fixes to do first, scores per stake ---- */
    function fairWord(score) { return score >= 100 ? 'Nothing found' : score >= 70 ? 'Minor issues' : score >= 40 ? 'Needs work' : 'Unfair by design'; }
    function renderFair() {
      const box = $('#vs-fair'); if (!box) return;
      if (!state.report || state.error) { box.innerHTML = ''; return; }
      const fair = kit.fairByDesign(state.report, { country: state.country }), lang = state.lang;
      if (fair.clean) { box.innerHTML = ''; return; }
      let h = '<div class="vs-sub">';
      if (fair.scam) {
        h += `<div class="callout" role="note" style="margin-bottom:18px"><p style="margin:0"><b>This page reads like fraud, not like a design choice.</b> If it imitates your brand, report it to ${esc(kit.scamDesk(state.country).name)} (${esc(kit.scamDesk(state.country).contact)}), ask your host for a takedown and warn your customers.</p></div>`;
      }
      if (fair.fixes.length) {
        h += `<h3>Fix these first</h3><p class="small">The most pressure removed for the least work. ${esc(kit.STAKE_LABEL[fair.lowest])} scores lowest: ${fair.stakes[fair.lowest].score} of 100 (100 = nothing found).</p><ol class="vs-fixes">${fair.fixes.map(function (fx) {
          const titles = fx.items.map(function (it) { return typeof it.title === 'string' ? it.title : kit.pick(it.title, lang) || it.code; });
          return `<li><p>${esc(fx.fix)}</p><p class="small">${esc(fx.effortLabel)} change (${esc(fx.effortHint)}). Solves: ${esc(titles.join('; '))}.</p></li>`;
        }).join('')}</ol>`;
        if (fair.totalFixes > 3) h += `<p class="small">${fair.totalFixes - 3} more fix${fair.totalFixes - 3 === 1 ? '' : 'es'} in the table above.</p>`;
      }
      h += `<details><summary>Fair-by-design score per stake</summary>
        <table class="stack"><thead><tr><th scope="col">Stake</th><th scope="col" class="num">Score</th><th scope="col">Reading</th><th scope="col">Found</th></tr></thead><tbody>${kit.STAKES.map(function (st) {
          const x = fair.stakes[st];
          return `<tr><td data-l="Stake">${kit.STAKE_LABEL[st]}</td><td class="num" data-l="Score">${x.score} of 100</td>
            <td data-l="Reading"><div class="bar" role="img" aria-label="${kit.STAKE_LABEL[st]}: ${x.score} out of 100"><i${x.score < 70 ? ' class="find"' : ''} style="width:${x.score}%"></i></div><span class="small">${esc(fairWord(x.score))}</span></td>
            <td data-l="Found">${plural(x.findings, 'finding', 'findings')}${st === 'money' && x.gaps ? ', ' + plural(x.gaps, 'truth gap', 'truth gaps') : ''}</td></tr>`;
        }).join('')}</tbody></table>
        <p class="src">${esc(fair.method)} A reading aid for your own pages, not a legal grade.</p></details>`;
      box.innerHTML = h + '</div>';
    }

    /* ---- Commitment label ---- */
    let labelLoading = false;
    function labelApi() { return V.label && typeof V.label.fromReport === 'function' ? V.label : null; }
    function ensureLabelApi() {
      if (labelApi() || labelLoading || typeof document === 'undefined') return;
      // core/veto-label.js is normally loaded by index.html; load it here if it is missing.
      labelLoading = true;
      const sc = document.createElement('script');
      sc.src = 'core/veto-label.js';
      sc.addEventListener('load', function () { labelLoading = false; if (!disposed) renderLabel(); });
      sc.addEventListener('error', function () { labelLoading = false; if (!disposed) { const c = $('#vs-lab-card'); if (c) c.innerHTML = `<div class="callout" role="alert"><p style="margin:0">The label module (core/veto-label.js) could not be loaded.</p></div>`; } });
      document.head.appendChild(sc);
    }
    function businessFor() {
      const b = state.business.trim();
      if (b) return { name: b };
      return { name: null };
    }
    function renderLabel() {
      const card = $('#vs-lab-card'), code = $('#vs-lab-code');
      if (!card) return;
      const L = labelApi();
      if (!L) { card.innerHTML = '<p class="small">Loading the label module…</p>'; ensureLabelApi(); return; }
      if (!state.report || !state.snapshot) {
        state.labelOut = null;
        card.innerHTML = `<p class="small" style="margin-top:18px">${state.unreadable ? 'No label: Veto could not read this page.' : 'Scan a page and its label appears here.'}</p>`;
        code.hidden = true;
      } else {
        try {
          state.labelOut = L.fromReport(state.report, { snapshot: state.snapshot, business: businessFor(), lang: state.lang, date: state.at ? state.at.slice(0, 10) : undefined });
          card.innerHTML = `<div class="vs-labelwrap">${state.labelOut.html}</div>`;
          if (V.gloss) Array.prototype.forEach.call(card.querySelectorAll('q[lang]'), function (q) { q.insertAdjacentHTML('afterend', V.gloss.tail(q.textContent, q.getAttribute('lang'))); });
          $('#vs-lab-json').value = JSON.stringify(state.labelOut.json, null, 2);
          $('#vs-lab-html').value = state.labelOut.html;
          code.hidden = false;
        } catch (e) {
          state.labelOut = null;
          card.innerHTML = `<div class="callout" role="alert"><p style="margin:0">The label could not be made: ${esc(e && e.message ? e.message : e)}</p></div>`;
          code.hidden = true;
        }
      }
      if (state.verifyRan) runVerify(false);
    }

    function demoLabel() {
      // A label that repeats the headline promise instead of the terms. Made up for the demo, and marked as such.
      if (!state.labelOut) return null;
      const j = JSON.parse(JSON.stringify(state.labelOut.json));
      const said = function (id, value) { j.lines[id] = { status: 'stated', value: value, quote: null, finePrintOnly: false, ok: true, warnings: [] }; };
      said('minimumTerm', { months: 0 });
      said('noticePeriod', { days: 0 });
      said('earlyCancelFee', { applies: false });
      said('autoRenew', { renews: false, periodMonths: null });
      said('cancel', { channels: ['online'], only: false, steps: null });
      if (j.lines.price && j.lines.price.value) { j.lines.price.value.includesEverything = true; j.lines.price.warnings = []; j.lines.price.ok = true; }
      if (j.lines.humanContact) { j.lines.humanContact.warnings = []; j.lines.humanContact.ok = true; }
      j.general = []; j.warnings = 0; j.summary = null;
      j.generated = { by: 'example written for the Veto demo', engine: null, date: j.generated && j.generated.date, quotesVerified: false };
      return j;
    }

    function mmValue(m, which) { const t = m[which]; return t ? kit.pick(t, state.lang) : ''; }
    const FIELD_NAME = { price: 'Price', billingPeriod: 'Billing period', minimumTerm: 'Minimum term', noticePeriod: 'Notice period', earlyCancelFee: 'Fee to leave early', autoRenew: 'Auto-renewal', cancel: 'How to cancel', humanContact: 'Human contact', virtualCurrency: 'Game money rate', schema: 'Format' };

    function runVerify(announce) {
      const box = $('#vs-vl-out'); if (!box) return;
      const L = labelApi();
      const text = $('#vs-vl').value.trim();
      if (!L) { box.innerHTML = '<p class="small">Loading the label module…</p>'; ensureLabelApi(); return; }
      if (!state.snapshot) { box.innerHTML = `<p class="small" style="margin-top:14px">${state.unreadable ? 'Not checked: Veto could not read this page.' : 'Scan a page first, then check the label against it.'}</p>`; state.verifyRan = false; return; }
      if (!text) { box.innerHTML = `<p class="small" style="margin-top:14px">Paste a label first, or load the example.</p>`; state.verifyRan = false; return; }
      state.verifyRan = true;
      let res;
      try { res = L.verify(text, state.snapshot, { report: state.report }); }
      catch (e) { box.innerHTML = `<div class="callout" role="alert" style="margin-top:14px"><p style="margin:0">${esc(e && e.message ? e.message : e)}</p></div>`; return; }
      if (res.ok && !res.verified) {
        // Nothing on the page contradicts the label, but part of it cannot be confirmed from the page: not a match, and not a mismatch either.
        const un = res.unverifiable || [];
        box.innerHTML = `<p class="verdict" style="margin:16px 0 0">Not confirmed: the page does not contradict the label, but ${un.length} claim${un.length === 1 ? '' : 's'} on it cannot be checked against the page.</p>
          <p class="small">${res.checked.length} lines checked. A claim the page never states (for example a renewal period, a minimum total, a notice period or a fee) is not a match: add it to the page or take it off the label.</p>
          <ol class="found vs-mm">${un.map(function (u) {
            return `<li><b>${esc(FIELD_NAME[u.field] || u.field)}${u.subfield ? ' · ' + esc(u.subfield) : ''}</b><p>${esc(kit.pick(u.text, state.lang))}</p>
              ${u.labelSays ? `<p class="small">The label says: ${esc(mmValue(u, 'labelSays'))}.</p>` : ''}</li>`;
          }).join('')}</ol>`;
        if (announce) { const first = box.querySelector('li'); if (first) first.setAttribute('tabindex', '-1'); }
        return;
      }
      if (res.ok) {
        box.innerHTML = `<p class="verdict good" style="margin-top:16px">The label matches this page.</p><p class="small">${res.checked.length} lines checked against the page and its fine print; every quote on the label was found word for word.</p>`;
        return;
      }
      box.innerHTML = `<p class="verdict bad" style="margin:18px 0 0">${res.mismatches.length} line${res.mismatches.length === 1 ? '' : 's'} on the label do${res.mismatches.length === 1 ? 'es' : ''} not match the page.</p>
        <ol class="found vs-mm">${res.mismatches.map(function (m) {
          const pq = m.pageQuote && m.pageQuote.quote ? m.pageQuote : null;
          return `<li><b>${esc(FIELD_NAME[m.field] || m.field)}</b><p>${esc(kit.pick(m.text, state.lang))}</p>
            ${m.kind === 'quote_not_found' ? `<p class="small">On the label: ${gq(m.label)}</p>` : ''}
            ${m.labelSays || m.pageSays ? `<p class="small">The label says: ${esc(mmValue(m, 'labelSays') || '(nothing)')}. The page says: ${esc(mmValue(m, 'pageSays') || '(nothing)')}.</p>${pq ? `<p class="small">${gq(pq.quote)}</p>` : ''}` : ''}</li>`;
        }).join('')}</ol>`;
      if (announce) { const first = box.querySelector('li'); if (first) first.setAttribute('tabindex', '-1'); }
    }

    const TABS = ['report', 'label', 'verify'];
    function selectTab(id, focus) {
      if (TABS.indexOf(id) < 0) return;
      state.tab = id;
      TABS.forEach(function (t) {
        const b = $('#vs-t-' + t), p = $('#vs-p-' + t);
        const on = t === id;
        b.setAttribute('aria-pressed', String(on)); p.hidden = !on;
        if (on && focus) b.focus();
      });
      if (id !== 'report') ensureLabelApi();
    }

    function markdown() {
      return kit.toMarkdown(state.report, { label: state.label || 'Pasted HTML', lang: state.lang, date: state.at, minor: state.minor, platform: state.platform, country: state.country, bytes: state.bytes });
    }

    function copyText(text, statusEl, fallbackEl, okMsg) {
      function fallback() {
        if (fallbackEl) {
          const d = fallbackEl.closest('details'); if (d) d.open = true;
          if (fallbackEl.tagName === 'TEXTAREA') { fallbackEl.focus(); fallbackEl.select(); }
          else {
            try { const range = document.createRange(); range.selectNodeContents(fallbackEl); const sel = root.getSelection(); sel.removeAllRanges(); sel.addRange(range); fallbackEl.focus(); } catch (e) { /* nothing more to do */ }
          }
        }
        statusEl.textContent = 'Copying is blocked here. The text is selected: press Ctrl+C or Cmd+C.';
      }
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(function () { statusEl.textContent = okMsg; }, fallback);
        } else fallback();
      } catch (e) { fallback(); }
    }

    function loadScene(i, quiet) {
      const sc = scenes[i];
      if (!sc) return;
      let html = '';
      try { html = sc.html({ lang: sc.lang || 'en' }); } catch (e) { setStatus('This example could not be generated: ' + (e && e.message ? e.message : e)); return; }
      inputGen++;
      ta.value = html; sceneHtml = ta.value; sceneTrusted = true;
      urlIn.value = 'https://' + (sc.domain || (sc.id + '.example')) + '/'; urlAuto = true;
      state.business = sc.name || ''; bizAuto = true; const bz = $('#vs-biz'); if (bz) bz.value = state.business;
      state.done = {};
      runScan(!quiet);
    }

    // ---- events ----
    const form = $('form.vs-in');
    form.addEventListener('submit', function (e) { e.preventDefault(); runScan(true); });
    ta.addEventListener('input', function () { inputGen++; sceneTrusted = false; state.done = {}; scheduleScan(); });
    // The address is part of the scan (it names the page and sets the host), so changing it scans the HTML again with it.
    urlIn.addEventListener('input', function () { inputGen++; urlAuto = false; if (state.html.trim() || ta.value.trim()) scheduleScan(); });
    $('#vs-load').addEventListener('click', function () {
      const v = $('#vs-example').value;
      if (v === '') { setStatus('Choose an example first.'); $('#vs-example').focus(); return; }
      loadScene(Number(v));
    });
    // No auto-load on 'change': arrow keys fire it on some platforms and would yank focus on every step.
    $('#vs-clear').addEventListener('click', function () {
      inputGen++; urlAuto = false; bizAuto = false; sceneTrusted = false; sceneHtml = '';
      state.business = ''; { const bz = $('#vs-biz'); if (bz) bz.value = ''; }   // a business name goes with its provenance: Clear resets both
      ta.value = ''; urlIn.value = ''; $('#vs-example').value = ''; state.done = {}; runScan(false); ta.focus();
    });
    $('#vs-file').addEventListener('change', function (e) {
      const f = e.target.files && e.target.files[0];
      if (!f) return;
      if (f.size > 5 * 1024 * 1024) { setStatus('That file is over 5 MB. Scan one page at a time.'); e.target.value = ''; return; }
      const gen = ++inputGen;
      clearTimeout(timer);
      f.text().then(function (text) {
        if (disposed || gen !== inputGen) return;   // something newer (typing, another file, Clear) came first
        sceneTrusted = false; sceneHtml = '';
        ta.value = text.replace(/^﻿/, '');
        // A second file replaces the name and business that the first one (or an example) filled in; typed values stay.
        if (!urlIn.value.trim() || urlAuto) { urlIn.value = f.name; urlAuto = true; }
        if (bizAuto) { state.business = ''; bizAuto = false; const bz = $('#vs-biz'); if (bz) bz.value = ''; }
        state.done = {};
        runScan(true);
      }, function () { if (!disposed && gen === inputGen) setStatus('Could not read that file.'); });
      e.target.value = '';
    });
    $('#vs-minor').addEventListener('change', function (e) { state.minor = e.target.checked; if (state.html.trim()) runScan(false); });
    $('#vs-platform').addEventListener('change', function (e) { state.platform = e.target.checked; if (state.report) render(); });
    $('#vs-lang').addEventListener('click', function (e) {
      const b = e.target.closest('button[data-lang]'); if (b) chooseLang(b.getAttribute('data-lang'));
    });
    // a language picked here is Veto's language everywhere; the settings listener below brings it back to this view
    function chooseLang(l) {
      setLang(l);
      if (app && typeof app.set === 'function') app.set({ lang: l });
    }
    function setLang(l) {
      if (['en', 'nl', 'fr', 'de'].indexOf(l) < 0 || l === state.lang) return;
      state.lang = l;
      el.querySelectorAll('#vs-lang button, #vs-llang button').forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-lang') === l)); });
      render();
    }
    panel.addEventListener('change', function (e) {
      const cb = e.target.closest('input[data-fix]'); if (!cb) return;
      state.done[cb.getAttribute('data-fix')] = cb.checked;
      const lab = cb.closest('.vs-fix'); if (lab) lab.classList.toggle('done', cb.checked);
      const left = out.querySelectorAll('input[data-fix]:not(:checked)').length;
      const ms = $('#vs-md-status'); if (ms) ms.textContent = left ? left + ' fix' + (left === 1 ? '' : 'es') + ' still open.' : 'All fixes ticked. Re-scan the changed page to confirm.';
    });
    panel.addEventListener('click', function (e) {
      const b = e.target.closest('#vs-copy'); if (!b || !state.report) return;
      const text = markdown();
      const md = $('#vs-md'); if (md) md.value = text;
      copyText(text, $('#vs-md-status'), md, 'Copied. Paste it into an issue, a pull request or an email.');
    });
    el.querySelectorAll('[data-copy]').forEach(function (b) {
      b.addEventListener('click', function () {
        const which = b.getAttribute('data-copy');
        copyText(which === 'ci' ? CI_EXAMPLE : CLI_USAGE, $('#vs-copy-status'), $(which === 'ci' ? '#vs-ci' : '#vs-cli'), which === 'ci' ? 'Workflow copied.' : 'Commands copied.');
      });
    });

    const tabs = $('.vs-tabs');
    tabs.addEventListener('click', function (e) {
      const b = e.target.closest('button[data-tab]'); if (!b) return;
      selectTab(b.getAttribute('data-tab'), false);
    });
    $('#vs-llang').addEventListener('click', function (e) {
      const b = e.target.closest('button[data-lang]'); if (b) chooseLang(b.getAttribute('data-lang'));
    });
    let bizTimer = 0;
    $('#vs-biz').addEventListener('input', function (e) {
      state.business = e.target.value; bizAuto = false;
      clearTimeout(bizTimer); bizTimer = setTimeout(function () { if (!disposed) renderLabel(); }, 200);
    });
    el.querySelectorAll('[data-lcopy]').forEach(function (b) {
      b.addEventListener('click', function () {
        if (!state.labelOut) return;
        const which = b.getAttribute('data-lcopy');
        const text = which === 'json' ? JSON.stringify(state.labelOut.json, null, 2) : state.labelOut.html;
        copyText(text, $('#vs-lab-status'), $(which === 'json' ? '#vs-lab-json' : '#vs-lab-html'), which === 'json' ? 'JSON copied. Publish it at /.well-known/veto-label.json.' : 'HTML copied. It carries its own styles; paste it next to your sign-up button.');
      });
    });
    $('#vs-vl-run').addEventListener('click', function () { runVerify(true); });
    $('#vs-vl-demo').addEventListener('click', function () {
      if (!labelApi()) { ensureLabelApi(); return; }
      if (!state.labelOut) { $('#vs-vl-out').innerHTML = `<p class="small" style="margin-top:14px">Scan a page first, then load the example.</p>`; return; }
      $('#vs-vl').value = JSON.stringify(demoLabel(), null, 2);
      runVerify(true);
    });

    let unsub = null;
    if (app && typeof app.onSettings === 'function') {
      try {
        unsub = app.onSettings(function (s) {
          const next = (s && s.lang) || (app.settings && app.settings.lang);
          if (next) setLang(next);
          const country = pickedCountry(s || app.settings);
          if (country !== state.country) { state.country = country; $('#vs-map').innerHTML = mapTable(); render(); }
        });
      } catch (e) { unsub = null; }
    }

    // Deep link: #scan:label or #scan:verify opens that tab.
    const param = app && app.route && app.route.param ? String(app.route.param).toLowerCase() : '';
    if (param === 'label' || param === 'verify') selectTab(param, false);

    render();
    // First visit, nothing pasted: open mid-use on the Nightreel example, still editable.
    const firstIdx = scenes.findIndex(function (s) { return s.id === 'nightreel'; });
    if (engineReady && firstIdx >= 0 && !ta.value.trim()) { $('#vs-example').value = String(firstIdx); loadScene(firstIdx, true); }

    return function cleanup() {
      disposed = true;
      clearTimeout(timer); clearTimeout(bizTimer);
      if (typeof unsub === 'function') { try { unsub(); } catch (e) { /* ignore */ } }
      el.innerHTML = '';
    };
  }

  (V.views = V.views || []).push({ id: 'scan', title: 'Veto Scan', order: 6, mount: mount });
})(typeof globalThis !== 'undefined' ? globalThis : this);
