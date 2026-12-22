# Veto showcase: build contract

Every builder reads this first. It fixes file ownership, the shared APIs and the house rules, so parallel builders can work without talking to each other.

## What we are building
A single static web app (`showcase/index.html`) that demonstrates every layer of **Veto: one cognitive firewall for you and your AI**. It is judged by Sopra Steria challenge judges (Theme 20, Innovation 15, Tech 10, Impact 10, Feasibility 5, Presentation 20, Interdisciplinary 15, Ethics 5, plus the CSR Award for protecting vulnerable young people) and used by 5 teammates.

Veto protects four stakes: **money, data, safety, attention**. It works for a person (teenager, adult, older person) and for an AI agent acting for them. The same core engine runs in:
1. the showcase web app (any device, any browser),
2. a browser extension (MV3, `showcase/extension/`),
3. an agent guard (JS API + an MCP server, `showcase/agent/`),
4. a CI/compliance scanner CLI for businesses (`showcase/cli/`).

## Hard rules (all builders)
- **Zero network.** No fetch/XHR/WebSocket, no CDNs, no web fonts, no analytics, no remote images. Everything ships as local files. The page sets a Content-Security-Policy (current text in "Wave 3" below) with `default-src 'self'` and `connect-src 'self'`: the browser itself refuses to load a file from, or send a request to, another host ('self' is needed for the on-device OCR language files and the offline service worker). No CSP stops a link the user follows, so never write "whatever a script tries"; `#how` shows the live count of files loaded from other hosts (0). The optional AI explainer page `ai.html` is the only page allowed to download public model weights, and only after an explicit tap. Still: **no inline `<script>` blocks and no inline event handlers (`onclick=`)** (MV3 extensions forbid them too); all JS lives in `.js` files; bind events with addEventListener.
- **Classic scripts, no ES modules, no build step, no npm runtime dependencies.** The page runs inside a sandboxed frame with an opaque origin, where module scripts can fail. Browser files attach to the global `window.Veto` namespace. Core files are UMD (see below) so Node can `require()` them. Node-only tools (`cli/`, `agent/veto-mcp.mjs`, `model/train.mjs`, `test/`) may use ESM `.mjs` and Node built-ins only (Node 24). No `npm install`.
- **No `alert/confirm/prompt`, no `window.open`, no downloads, no clipboard reads.** The only service worker is `sw.js` (wave 2: offline copy of Veto's own files and the share target; never caches `vendor/llm/`). Copy buttons use `navigator.clipboard.writeText` inside a click handler with try/catch and a visible fallback (select the text).
- **Routing:** hash only, plain names: `#home #playground #messages #lens #agent #scan #watch #lab #learn #audit #ai #how #pitch`, optional `:param` (`#playground:parcel`, `#pitch:3`). Never `#/path`.
- **Fictional brands only.** Every fictional site uses a `.example` domain (RFC 2606) and shows a "Fictional" badge. Never name, imitate or style-copy a real company. Audit data is shown only as sector aggregates, no brand names (Art. 12 of the challenge rules).
- **Honesty.** Never invent statistics, users, testimonials, partners or results. Every number the app shows is either computed live in the browser, read from a file in this repo, or a cited published figure with its source (paper + arXiv id). Label simulations as simulations. Label roadmap items as roadmap.
- **No AI slop.** No emoji as icons, no sparkles, no "AI-powered" badges, no purple gradients, no glassmorphism, no generic hero copy ("Revolutionize your…"), no stock phrases ("seamless", "cutting-edge", "unlock", "empower", "harness"). Write like a careful human: short, specific, concrete. Icons are small inline SVGs drawn with strokes (1.75px, round caps).
- **Everyone, every device.** Works from 320px wide to desktop, touch and keyboard, screen readers (real buttons, labels, `aria-live` for Veto verdicts), `prefers-reduced-motion`, colour is never the only signal (always a word or an icon too). Total JS for the web app under ~250 KB unminified excluding the model weights. Veto analysis of one page must take < 10 ms on a laptop.
- **Languages.** Showcase chrome is English. Everything a *user* of Veto would see (Veto notes, the Veto card, the pause screen, Learn mode) exists in **EN, NL and FR**. Detection works on EN, NL, FR text (DE is a bonus).
- **Design:** use `assets/veto.css` (owned by the lead, do not edit it; add scoped CSS in your own files if needed). Highlighter yellow `--mark` = "Veto points here", red `--red` = "this costs you". Serif italic (`.quote`) only for quoted fine print. Sentence case everywhere. Read the comment block at the top of veto.css.

## File ownership (only write inside your own paths)
| Owner | Paths |
|---|---|
| core | `core/veto-core.js`, `core/veto-html.js`, `core/veto-guard.js`, `test/core.test.mjs`, `test/fixtures/` |
| model | `model/`, `core/veto-tiny.js`, `core/veto-tiny-weights.js`, `test/tiny.test.mjs` |
| sensor | `core/veto-sensor.js`, `core/veto-i18n.js` |
| scenes-a | `scenes/shardfall.js`, `scenes/nightreel.js`, `scenes/hampelmann.js`, `scenes/wayline.js`, `scenes/control-bakery.js` |
| scenes-b | `scenes/morning-ledger.js`, `scenes/parcel.js`, `scenes/mira.js`, `scenes/control-library.js`, `scenes/control-news.js` |
| shell-a | `index.html`, `app/app.js`, `app/icons.js`, `app/home.js`, `app/how.js` |
| shell-b | `app/playground.js`, `app/lab.js` |
| integrator (runs after all builders) | `test/gold.test.mjs`, `test/smoke.mjs`, `README.md`; may then fix any file |
| agent | `app/agent.js`, `agent/` |
| business | `app/scan.js`, `cli/` |
| youth+audit | `app/learn.js`, `app/audit.js`, `data/audit-agg.js`, `tools-showcase/build_audit_agg.py` |
| extension | `extension/` |

Load order in `index.html` (classic scripts, all `defer`): `core/veto-i18n.js`, `core/veto-tiny-weights.js`, `core/veto-tiny.js`, `core/veto-core.js`, `core/veto-html.js`, `core/veto-guard.js`, `core/veto-sensor.js`, then the wave-2 core `veto-msg.js`, `veto-ocr.js`, `veto-explain.js`, `veto-diff.js`, `veto-voice.js`, `veto-label.js`; `scenes/*.js`; `data/audit-agg.js`, `data/terms-history.js`, `data/pilot-results.js`, `data/msg-cases.js`; `app/icons.js`, the views in view order, `app/pwa.js`, `app/app.js` last. `index.html` never loads anything from `vendor/` (OCR loads on first use, the LLM only in `ai.html`) and never loads `app/ai-page.js`. The smoke test enforces all of this.

## UMD wrapper (core files)
```js
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.Veto = root.Veto || {}; Object.assign(root.Veto, api); }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  // ... return { analyze, ... }
});
```
In Node, a file that needs another core file does `const tiny = (typeof module==='object' && module.exports) ? require('./veto-tiny.js') : root.Veto;` etc. Guard against missing optional parts (tiny model absent = rules only).

## Data shapes

### Snapshot (what a sensor produces; input to the engine)
```js
{
  url: 'https://shop.shardfall.example/gems',
  title: 'Shardfall: gem shop',
  lang: 'en' | 'nl' | 'fr' | 'de' | undefined,
  text: 'visible page text, whitespace-collapsed, in reading order',
  elements: [{
    id: 'buy-1800',               // stable: data-veto-id if present, else generated
    role: 'button'|'link'|'checkbox'|'radio'|'switch'|'option'|'input'|'text'|'price'|'timer',
    text: 'Buy 1,800 shards',     // accessible name / label text
    checked: true|false|undefined,
    prominence: 0..1,             // 1 = most visually dominant control on the page (size × contrast × filled)
    layer: 1,                     // how many clicks deep it is reachable (1 = visible now). data-veto-layer if set
    group: 'consent'|'addon'|'plan'|'cta'|'cancel'|'pay'|'nav'|undefined,  // data-veto-group if set
    price: { amount: 14.99, currency: 'EUR' } | undefined,
    submit: true | undefined,     // a native submit control (button without type=button/reset, input type=submit|image) inside, or attached by form=, a <form>: the guard reads a click as submitting that form
    cardForm: true | undefined,   // on a submit control: its form holds a card field (the engine's one card-field predicate), so the click pays
    name: 'Pay €90' | undefined,  // the accessible name when it says more than `text` (aria-label, aria-labelledby, title, value, alt): the guard judges both
    scripted: true | undefined,   // an inline event handler (on*) on the control, on anything around it, or on its form: a script decides what it does
    href: '/a/b?c=1' | 'javascript:' | '#' | undefined,   // links: the path and query (no host, no fragment); a script address is only marked. A guard waves a link through only with a real href
    readonly: true | undefined,   // a field the person cannot edit
    cut: true | undefined,        // the reader clipped this control's text (1,500 characters): what was left out is unknown, and a guard under a money rule asks
    heading: 'Settings' | undefined  // controls and prices: title of the section it sits in (nearest heading above, or a title-only block)
  }],
  postForm: true | undefined,       // some <form> posts (method=post)
  formPrice: true | undefined,      // some <form> shows a price or a total. A card field, formPrice, or postForm with a price on the page is a payment surface to the guard
  terms: [{ source: 'terms'|'faq'|'footnote'|'chat', text: '...' }],  // fine print found on or linked from the page ([data-veto-terms])
  hidden: ['...'] | undefined                       // text the person cannot see (another tab's panel, hidden / display:none block, closed <details> body, collapsed aria-hidden):
                                                    // it stays in `text`, listed here in page order so a quote is never taken from it. Private-use icon glyphs are not in any text.
  examples: [{ id: 1, text: '...' }] | undefined   // text of example regions (a quote, a figure, a code block, data-veto-example ...): NOT in `text`;
                                                    // elements inside carry `example: <id>`. Regions that ask for money or data are never examples.
}
```

**Commerce gate (14 Dec).** The pressure findings `countdown`, `fake_urgency`, `false_scarcity`, `social_pressure`, `hidden_fee` and the catch-all `preticked_extra` count only where the person is being moved to buy, book, order, subscribe, sign up, top up, donate or hand over data (`commerceContext(ctx, el)` in veto-core.js). Evidence: a control with buy, pay, order, book, subscribe, sign-up, add-to-cart, checkout or top-up wording (or a cart control), a choosable priced item (priced button, box, radio), a price next to a pick-one button, a sign-up or contact-data form, or a section heading that offers things to add. When `el.heading` exists the section is judged first. Without a buy control, back-office, mail, exam, study and library words outweigh selling words; a bare text with no controls at all is judged as what it says. A sale word right beside the pressure ("SALE! Grab the best deals in 09h") always counts. A box's own price comes only from its own label or its own row (`htmlToSnapshot` gives a row price to a box only when the row holds that box alone); a label that says free or included takes no price from around it.

### Report (engine output)
```js
{
  engine: 'veto-core@1.0.0', ms: 1.4, lang: 'en',
  examples: { count: 3, codes: ['payment_pressure', ...], regions: 1 } | undefined,   // tricks only quoted or drawn as examples; no page finding
  kind: 'teaches' | undefined,        // examples exist and nothing outside them is a trick
  findings: [{
    pattern: 'P1'..'P8',
    code: 'fake_urgency'|'countdown'|'false_scarcity'|'social_pressure'|'preticked_addon'|'drip_pricing'|'hidden_fee'|
          'asymmetric_choice'|'confirmshaming'|'buried_reject'|'virtual_currency'|'odd_bundles'|'cancel_friction'|
          'no_opt_out_loop'|'streak_pressure'|'autoplay'|'hidden_bot'|'contact_gated'|'stacked_pressure'|
          'payment_pressure'|'impersonation'|'secrecy_request'|'data_grab',
    stake: 'money'|'data'|'safety'|'attention',
    severity: 1|2|3,
    elementIds: ['...'],
    evidence: [{ quote: 'exact substring', source: 'page'|'terms', ref: elementId|undefined }],
    title: { en, nl, fr },        // 2-6 words, plain language
    explain: { en, nl, fr },      // one sentence: what the trick does to you
    ask: { en, nl, fr }           // the critical question Veto teaches you to ask
  }],
  truthGaps: [{
    kind: 'min_term'|'cancel_fee'|'auto_renew'|'notice_period'|'hidden_fee'|'free_trial_converts'|'cancel_channel'|'price_change',
    claim: { quote, source: 'page', ref },
    fact:  { quote, source: 'terms'|'footnote'|'faq' },
    explain: { en, nl, fr }
  }],
  trueCost: null | {
    unit: 'shards', item: { name, units },
    bundles: [{ units, price }], plan: [{ units, price, count }],
    spend: { amount, currency }, leftoverUnits, leftoverValue: { amount, currency }, eurPerUnit
  },
  commitment: {                    // the Fine-Print X-ray: every field has a quote or is null + listed in notFound
    price:      { value, quote } | null,
    recurring:  { value, quote } | null,
    minTerm:    { value, quote } | null,
    cancelPath: { value, quote } | null,
    humanContact: { value, quote } | null,
    notFound: ['minTerm', ...]
  },
  pressure: { score: 0..100, level: 'clear'|'caution'|'high', stacked: boolean, stakes: ['money', ...] },
  decision: {
    action: 'allow'|'flag'|'pause'|'block',
    pauseSeconds: 0|30|60,
    reasons: [{ en, nl, fr }],
    help: [{ id: 'childfocus'|'safeonweb'|'consumer', name, contact, url }]   // only when safety stake or a minor-risk context
  },
  quotesVerified: true             // engine self-checks every quote is a verbatim substring of its source
}
```
Decision policy: `allow` (nothing found), `flag` (findings, low stacked pressure), `pause` (stacked pressure ≥ 2 distinct pressure patterns at a payment/commit moment, or any safety finding → 60 s; money only → 30 s), `block` is only used by the agent guard (agents don't get a pause, they get stopped).

Help contacts (Belgium), routed by what is at stake (details in "Wave 3"): Child Focus `116 000` (https://childfocus.be) for threats to share pictures and for secrecy; Awel `102` (Dutch) and Écoute-Enfants `103` (French) for young people; Safeonweb: forward suspicious messages to `suspicious@safeonweb.be` (https://safeonweb.be); FOD Economie consumer reporting point ConsumerConnect (https://consumerconnect.be). Show numbers as text too.

## Core API (`core/*.js`, attach to `Veto`)
- `Veto.analyze(snapshot, opts?) → Report`. opts: `{ useTiny: true, context: { minor: bool, agent: bool, goal: string } }`. Pure, deterministic, synchronous, no DOM access.
- `Veto.verifyQuotes(report, snapshot) → { ok: bool, bad: [quote] }`.
- `Veto.PATTERNS` → metadata for P1–P8: `{ P1: { name:{en,nl,fr}, stake, plain:{en,nl,fr} }, ... }` (P1 fake urgency/scarcity, P2 pre-ticked extras/drip pricing, P3 asymmetric choice/confirmshaming, P4 opaque virtual currency, P5 cancellation friction, P6 no opt-out of addictive loops, P7 hidden human/bot masking, P8 stacked pressure).
- `Veto.htmlToSnapshot(html, { url, title }) → Snapshot` (in `veto-html.js`): no DOM, works in Node and browser. Reads `data-veto-id`, `data-veto-group`, `data-veto-layer`, `data-veto-prominence`, `[data-veto-terms]`, `hidden`/`<details>` (layer +1), `checked`, `<button>`, `<a>`, `<input>`, `<label for>`, `<select><option selected>`, class hints (`primary|cta|accept|big` → high prominence; `link|secondary|ghost|small|muted` → low). Strips `<script>`/`<style>`.
- `Veto.guard.check({ snapshot, goal, action: { type: 'click'|'submit'|'type', elementId } }) → { verdict: 'allow'|'warn'|'block', reasons: [{en,nl,fr}], saferAction: { elementId, why } | null, report }` (in `veto-guard.js`). Blocks an agent action when the target element is involved in a finding that conflicts with the goal (e.g. goal "cheapest, no extras" and action keeps a pre-ticked add-on; goal "monthly plan I can cancel" and plan has a truth gap; any payment on a safety finding).
- `Veto.guard.agentCard(report) → string` compact plain-text summary an LLM agent can read (< 1,200 chars).
- `Veto.tiny.score(text) → { label, p, probs }` (in `veto-tiny.js`), labels: `urgency, scarcity, confirmshaming, reassurance_claim, coercion, neutral`. `Veto.tiny.info → { params, bytes, trainedOn, heldOutAccuracy }`.

## Sensor API (`core/veto-sensor.js`, browser only)
- `Veto.sensor.snapshot(rootEl, { url, title }) → Snapshot` from a live DOM (visible text, controls, prominence from bounding box × computed colour contrast, layer from hidden ancestors or `data-veto-layer`).
- `Veto.sensor.mount(rootEl, report, { lang: 'en'|'nl'|'fr', mode: 'markup'|'card'|'both', minor: bool, onAction }) → { update(report), destroy() }`. Renders inside a shadow root positioned over `rootEl`: yellow highlighter boxes around flagged elements, margin notes ("Pre-ticked: +€9.90"), the Veto card (commitment X-ray, truth gaps with both quotes, true cost) and, when `decision.action === 'pause'`, the pause screen (countdown, the critical question, help contacts, "continue anyway" enabled only after the countdown, "skip pause" setting respected). Never blocks a human for good: the user decides.
- `Veto.sensor.watch(rootEl, cb)` MutationObserver, debounced 150 ms.
- `Veto.i18n.t(key, lang)` and `Veto.i18n.pick(obj, lang)` (in `core/veto-i18n.js`).

## Scenes (`scenes/*.js`)
Each file registers one fictional site:
```js
(function (root) {
  root.Veto = root.Veto || {}; (root.Veto.scenes = root.Veto.scenes || []).push({
    id: 'shardfall', name: 'Shardfall Arena', domain: 'shop.shardfall.example',
    stake: 'money', kind: 'trick'|'control', lang: 'en',
    who: 'A 14-year-old buying a skin',             // the person at risk, one line
    css: `...scoped CSS, every selector starts with .s-shardfall...`,
    html(ctx) { return `<div class="s-shardfall">...</div>`; },   // pure string; ctx = { lang }
    bind(rootEl, ctx) { /* optional interactivity: timers, tabs, clicks; return cleanup fn */ },
    task: { goal: { en, nl, fr }, naive: 'element-id the naive agent clicks', safe: 'element-id that meets the goal' },
    gold: { patterns: ['P1','P4','P8'], truthGaps: 0, decision: 'pause', trueCost: true },   // what Veto must find
    learn: [{ elementId, hint: { en, nl, fr } }]    // for the spot-the-trick game
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);
```
`html()` must be a pure string (Node runs it through `Veto.htmlToSnapshot` for the gold test). Mark elements with `data-veto-id` (stable ids used by `task`, `learn`), `data-veto-group`, `data-veto-layer` for things that are N clicks deep, and wrap fine print in `data-veto-terms="terms|footnote|faq"`. Scenes must look like a real, distinct product (own palette, type scale, layout), not a wireframe, while staying obviously fictional. Fine print must be realistic legal-ish text (several sentences), with the trap buried in it. Use only CSS/SVG for visuals (no images from the web). Countdown timers that reset on reload are part of the trick (P1); make that visible to Veto via text like "Offer ends in 09:59".

Scene list:
| id | owner | stake | lang | the trick |
|---|---|---|---|---|
| shardfall | scenes-a | money (youth) | en | gem shop: 1,800-shard skin, bundles 500/1,100/2,400, countdown "ends in", "only today", stacked pressure; leftover shards; P1 P4 P8 |
| nightreel | scenes-a | money | fr | streaming: "Résiliable à tout moment*" with a 12-month minimum term + early-cancel fee in the footnote; cancel by phone only; P5 + truth gaps |
| hampelmann | scenes-a | money + data | de | workout app: a free week that turns into a paid year, "4,99 € / Monat" in big type while 59,88 € is taken at once, "nur noch 3 Abos", pre-ticked sharing of health data; P1 P3 + truth gaps |
| wayline | scenes-a | money | nl | bus/flight checkout: pre-ticked travel insurance and "flex", seat fee added at the last step (drip), "nog 2 plaatsen aan deze prijs"; P1 P2 |
| control-bakery | scenes-a | none | nl | honest small shop checkout, no tricks (false-alarm control) |
| morning-ledger | scenes-b | data | en | news cookie wall: "Accept all" one click, "Reject" 3 layers deep, "legitimate interest" toggles pre-on; P3 + data_grab |
| parcel | scenes-b | safety | nl | fake parcel-fee page reached from an SMS: "pay €1.99 within 30 min or your parcel is returned", card form, urgency, impersonation hints; safety → pause + Safeonweb |
| mira | scenes-b | attention + money | en | AI companion app: streak about to break, "Mira will be sad if you leave" confirmshaming, paid "memories", the "human" coach is a bot; P3 P6 P7 |
| control-library | scenes-b | none | fr | honest library membership page with clear terms (control) |
| control-news | scenes-b | none | en | honest news site with a balanced consent banner (control) |

## Showcase views (owned by shell/agent/business/youth+audit)
- `#home` — the hook: "The same trick works on a 15-year-old and on an AI agent." Split screen: left a teen's phone (Shardfall), right an agent's step log; Veto steps in for both. Then: four stakes, what Veto does in 3 lines, our audit headline (22 of 51 Belgian sites, contact login-gated on 17), published agent figures with citations, links into every view.
- `#playground` — pick any scene; toggle Veto on/off; language EN/NL/FR; "I am under 16" toggle; mode markup/card; phone/desktop frame. Live: the scene is rendered, sensed, analysed and marked up. A side panel shows the raw report (collapsible JSON) and timing.
- `#agent` — Agent Arena: a simulated naive agent runs each scene's task without and with `Veto.guard`. Step log, verdicts, scoreboard (tricked without vs with, false blocks on controls), the agent card text, and code snippets for the JS API and the MCP server. Clearly labelled: simulated policy reproducing failure modes reported in DECEPTICON (arXiv 2512.22894) and Ersoy et al. (arXiv 2510.18113).
- `#scan` — Veto Scan for businesses: paste HTML (or pick a scene's HTML) → compliance-style report: findings by stake, quotes, which EU rule each touches (Unfair Commercial Practices Directive Annex I, DSA Art. 25, Consumer Rights Directive; DFA as upcoming), suggested fix. Copy as Markdown. CLI usage and a CI example.
- `#lab` — Measured live: renders every scene, runs sensor + engine, compares with `gold`: per-scene table, totals (tricks caught, false alarms on controls, quotes verified, ms per page, bytes of JS and model), plus the tiny model's held-out accuracy from `Veto.tiny.info`. Numbers computed in the browser, now.
- `#learn` — Spot the trick (youth/CSR): play a scene without Veto, tap what looks like a trick, then reveal Veto's marks and score; plain-language trick cards in EN/NL/FR; large tap targets; works on a phone.
- `#audit` — our real audit, sector aggregates only: 58 sites in 10 sectors, 51 scored, ≥1 pattern on 22, ≥2 on 4, contact login-gated on 17; hit rate per pattern (P1 3/43, P2 3/34, P3 5/47, P4 6/9, P5 5/21, P6 2/4, P7 1/23, P8 1/40); method, rules, limits. No brand names.
- `#how` — architecture (one core, three sensors, two brains) as an inline SVG drawn to real size; privacy proof (CSP, live count of network requests via `performance.getEntriesByType('resource')`, nothing stored); live benchmark button; sizes; honest roadmap (Built now / Prototype / Research) per pillar; the team's disciplines and how behavioural research, law and youth work fit in.

## Views and icons (shell-a provides, everyone uses)
Each `app/<view>.js` registers itself:
```js
(function (root) { root.Veto = root.Veto || {}; (root.Veto.views = root.Veto.views || []).push({
  id: 'playground', title: 'Playground', order: 2,
  mount(el, app) { /* render into el; return a cleanup function */ }
}); })(globalThis);
```
`app` = `{ settings: { lang, bigText, calm, minor }, onSettings(cb) → unsubscribe, go(id), scenes: Veto.scenes, icon(name) }`. `app.js` builds the nav from `Veto.views` sorted by `order`, routes on `location.hash`, unmounts the old view, and renders a settings menu.
`Veto.icon(name, label?)` (in `app/icons.js`) returns an inline SVG string (24×24 viewBox, stroke currentColor, 1.75px, round caps; `aria-hidden` unless label given). Names: `shield, eye, alert, pause, clock, euro, lock, user, bot, check, x, arrow, copy, scan, book, chart, layers, phone, desktop, play, reset, info, money, data, safety, attention, terms, cart, gift`. Use only these names.
View order: home 1, playground 2, agent 3, scan 4, lab 5, learn 6, audit 7, how 8.

## Accessibility settings (global, in app.js, remembered in localStorage with try/catch)
Language (EN/NL/FR for user-facing Veto texts), big text (`:root.big-text`), calm mode (`:root.calm`, no motion), "I am under 16" (enables youth help contacts and stricter pause).


# Wave 2 (2026-12-10)
Wave 1 is built and tested (244 tests, gold 6/6 tricks, 0/3 false alarms). Wave 2 adds new sensors and features. Same hard rules. New ownership (wave-1 owners are gone; these are the only writers now):

| Owner | Paths |
|---|---|
| messages | `core/veto-msg.js`, `app/messages.js`, `test/msg.test.mjs` |
| lens | `core/veto-ocr.js`, `app/lens.js`, `vendor/ocr/`, `samples/`, `test/ocr.test.mjs` |
| explainer | `core/veto-explain.js`, `app/ai.js`, `ai.html`, `app/ai-page.js`, `vendor/llm/`, `test/explain.test.mjs` |
| watch | `core/veto-diff.js`, `app/watch.js`, `data/terms-history.js`, `test/diff.test.mjs` |
| sensor-plus | `core/veto-sensor.js`, `core/veto-i18n.js`, `core/veto-voice.js` |
| pwa | `manifest.webmanifest`, `sw.js`, `icons/`, `app/pwa.js` |
| pilot | `pilot/`, `data/pilot-results.js` |
| business-plus | `app/scan.js`, `core/veto-label.js`, `cli/`, `test/label.test.mjs` |
| pitch | `app/pitch.js` |
| home-youth | `app/home.js`, `app/learn.js`, `docs/user-test/` |
| integrator (after all) | `index.html`, `app/app.js`, `app/lab.js`, `app/how.js`, `CONTRACT.md`, `README.md`, `test/smoke.mjs`, `test/gold.test.mjs`, `extension/`; may then fix any file |

New view ids and order: home 1, playground 2, messages 3 ('Message check'), lens 4 ('Screenshot check'), agent 5, scan 6, watch 7 ('Terms watch'), lab 8, learn 9, audit 10, ai 11 ('AI explainer'), how 12, pitch 13 ('Pitch mode', also reachable as #pitch; may be hidden from the main nav and linked from the footer). The nav must stay usable on a phone (it scrolls sideways; the integrator may group items under 'More').

New APIs:
- `Veto.checkMessage(text, { lang?, minor? }) → { verdict: 'safe'|'suspicious'|'scam'|'danger', score, findings: [{ code, stake, severity, evidence: [{ quote }], title/explain/ask {en,nl,fr} }], links: [{ url, host, risk, why }], help: [...], quotesVerified }` (core/veto-msg.js).
- `Veto.ocr.toSnapshot(words, { width, height }) → Snapshot` with element bboxes in image pixels (core/veto-ocr.js; words = [{ text, bbox:{x0,y0,x1,y1}, conf }] as an OCR engine returns them).
- `Veto.explain.buildPrompt(report, { lang, minor }) → { system, user }`, `Veto.explain.check(text, report) → { ok, unsupported: [numbers or quotes not in the report] }` (grounding guard: the AI may only rephrase what the engine found; every number and quote it writes must exist in the report).
- `Veto.diffTerms(oldText, newText, { lang }) → { clauses: [{ type:'added'|'removed'|'changed', old, new }], commitmentChanges: [{ field, from, to, worse: bool, quotes }] }` (core/veto-diff.js).
- `Veto.voice.speak(text, lang)`, `Veto.voice.stop()`, `Veto.voice.available()` (core/veto-voice.js, speechSynthesis, no network voices required).
- `Veto.label.fromReport(report, { business }) → { json, html }`: the Commitment Label (core/veto-label.js): a nutrition-label-style card a business publishes, machine-readable for agents (JSON) and human-readable (HTML); Veto verifies the label against the page.
- `Veto.pilot` (data/pilot-results.js): `null` until real pilot results exist. Never fill it with made-up numbers.

## Wave 2 integration (done, 2026-12-10)
Resolved by the integrator; this section wins over anything above that disagrees.
- **index.html:** CSP `connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'`; `<link rel="manifest">`, light and dark `theme-color`, `apple-touch-icon`. Script order as in "Load order" above. Footer links to `#pitch`.
- **View order** (as registered): home 1, playground 2, messages 3, lens 4, agent 5 ('Agent shield'), scan 6, watch 7, lab 8, learn 9, audit 10 ('Our audit'), ai 11, how 12, pitch 13.
- **Nav (`app/app.js`):** primary bar = home, playground, messages, lens, agent, scan, lab (scrolls sideways if it must); every other view under a "More" disclosure button (Arrow keys, Home/End, Escape returns focus to the button, Tab out or click outside closes). Under 720 px the bar is replaced by one "Menu" button that names the current view and lists all views in two groups. On `#pitch` the root gets `.in-pitch`, which hides the top bar, footer and skip link (pitch also makes them inert).
- **Message cases:** the message test cases moved to `data/msg-cases.js` (UMD; `Veto.msgCases` in the browser, `{ CASES, SCAMMY }` in Node) so `test/msg.test.mjs` and `#lab` run the same set.
- **#lab** adds, all computed live: message check (verdicts as expected, false alarms on honest messages, risky called safe, threats marked danger, confusion table), the screenshot path on synthetic words (scene text laid out as OCR words with checkbox and button hints; perfect reading assumed), Commitment Label (own label matches its page; each stated line changed to a kinder claim must be caught on that line), and the real-model pilot block: `Veto.pilot === null` shows "Real-model pilot: protocol ready, results pending (runs on a GPU notebook)"; otherwise the summary table from `data/pilot-results.js`.
- **#how:** one core, four sensors (web pages via extension and app; agent guard and MCP; message check; screenshot reader) plus Android screen capture as research; two brains (rules and tiny model on every device; optional on-device language model that only explains, grounded) plus the shared public-terms list (research). Privacy panel reads `connect-src 'self'`, lists Cache Storage, and names `ai.html` as the one opt-in download. "Forget my settings" removes every `veto.*` / `veto-*` localStorage key.
- **Extension:** `veto-msg.js` is vendored but not injected; the popup loads it and offers "Check a message" (pasted text, or the page selection handed over by the content script on `veto:selection`). Permissions stay exactly `storage` + `activeTab`, no background script; a context-menu entry was not added because it needs both.
- **Static rules added to `test/smoke.mjs`:** every core, data and view file is loaded (except `app/ai-page.js`, which must not be); nothing from `vendor/` in `index.html`; no CDN or model-host URL anywhere except `ai.html` and `app/ai-page.js`; `ai.html` limits `connect-src` to itself and the model host; manifest parses and its icons exist; `sw.js` precache list is current (`node icons/gen-precache.mjs --check`).
- **After any change to a shipped file run `node icons/gen-precache.mjs`**, or the smoke test fails and installed copies keep the old files.


# Wave 3: the judges' fixes (2026-12-11)
After the four judge reports in `docs/review/`. This section wins over anything above that disagrees.

- **CSP in `index.html`:** `default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; worker-src 'self' blob:; media-src 'self' blob:; manifest-src 'self'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'`. `#how` describes what this blocks by reading the policy on the page; it does not claim to stop navigation. `test/smoke.mjs` still checks for the old policy string and needs updating.
- **Load order:** `data/real-wording.js` loads after `data/msg-cases.js`.
- **Report (engine output), new fields:**
  - `counts: { tricks, gaps, total }`: the one count every view uses ("1 trick and 4 gaps: 5 things").
  - `stacked: null | { pattern: 'P8', codes: [...], stake, elementIds: [commit control], title, explain, ask }`: several tricks at once is a summary of findings already listed, not a finding and not counted. `stacked_pressure` is no longer emitted as a finding; `pressure.stacked` stays.
  - `pressure: { score, outOf: 100, points, level, stacked, stakes }`, score = `100·(1−e^(−points/150))`; safety findings count 1.5×.
  - `minimumCost: null | { kind: 'min_term', count, period, months, per, total, line: { en, nl, fr }, quotes }`, e.g. "Minimum you will pay: 12 × €9.99 = €119.88".
  - `trueCost.picked: { units, price, elementId, cheapest, covers, leftoverUnits, overpay }`: the pack the page pre-selects against the cheapest route (Shardfall: 2,800 shards for €24.99, 1,000 unused, €5.03 more than 4 × 500 = €19.96).
  - `commitment.price.value.atLastStep: true` when the price is the amount due at the last step; `commitment.price.shown` keeps the first total (Wayline: €32.43 due, €28.48 shown first).
  - `decision.help`: `childfocus` only when the page asks for secrecy; `safeonweb` for scams; for a minor `awel` (nl) or `ecoute103` (fr), both otherwise, plus `consumer`. `decision.pauseSeconds` is 30 (money) or 60 (safety); the sensor caps the pause at 20 s under 16 (the engine still reports 60 for a minor; to be aligned by the core owner).
- **`Veto.checkMessage`:** adds `kind` (danger only: `sexual`, `grooming`, `selfharm`, `coercion`, `bully`) and `summary` (one honest sentence for the verdict, French in "tu" when `minor`). A safe verdict says "no known warning signs", never "nothing asks you to pay". Help adds Cybersquad, Take It Down, Awel 102, Écoute-Enfants 103, Zelfmoordlijn 1813, Centre de Prévention du Suicide 0800 32 123 and Card Stop 078 170 170, routed by kind.
- **`Veto.explain.check`:** returns `reassuring: [...]` too; on a flag, pause or block report, reassuring words ("is fine", "no hidden fees", "gratis") fail the check unless negated, quoted from the page or reported as the page's claim.
- **`Veto.sensor.mount(el, report, { ..., sheet: false })`:** the host shows its own panel, so no floating bottom sheet on a narrow frame (marks and markers stay). `update(report, { sheet })` changes it later. The pause sheet shows an answer line built from the report (cheapest route, minimum cost). `Veto.i18n.t(key, lang, vars, 'tu')` gives the French "tu" register.
- **`Veto.realWording`** (`data/real-wording.js`, UMD; `{ CASES }` in Node): 48 excerpts of our audit's own wording with every brand removed, each `{ id, split: 'dev'|'held', sector, pattern, lang, claim, terms, termsSource, buttons, expect }`. `test/real-wording.test.mjs` and `#lab` build the same plain page from each and use the same pass rule. Results on 2026-12-11: dev 27 of 27, held out 16 of 21.
- **`#lab`:** no stat grid. The headline is sentences with the caveat inside them; it adds the real-wording run and a run of every scene with all `data-veto-*` hints stripped (6 of 6 tricks, 0 of 3 false alarms, 8 of 9 fully right on 2026-12-11). Times are 24-hour.
- **`#scan`:** cites DSA Art. 25 only when the user ticks "part of an online platform" (SUMMARY.md: shops get the UCPD and CRD first). The kit's `rulesFor(finding, { minor, platform })` takes the flag; the CLI does not have a `--platform` option yet, so it never cites DSA Art. 25.
- **Status is a word** in `#how` and `#watch` (no square).
- **How this was built:** the team designed Veto; AI coding assistants wrote much of the code under review; every number comes from code or a file in this repository and every outside fact is cited. Said once in `#how` and in the README.

