# Veto showcase

Veto is one cognitive firewall for you and for the AI agent that acts for you. It reads a web page, a message or
a screenshot, marks the pressure on it (fake countdowns, pre-ticked extras, buried "reject", game money, cancel
traps, bots posing as people, "pay this parcel fee within 2 hours"), holds the big promise against the fine print,
and gives the decision back: to the person, with a short pause when the pressure stacks up, or to the agent, with a
block and a safer action. The agent guard enforces what the user said outright: it blocks clear violations ("do not buy
anything", "no subscription", a price over the spending limit) and, under a money rule (a spending limit, "do not buy", "no subscription", "no extras"), allows only what it can tell is
not a purchase (reading, a plain link, a refusal, unticking a named extra, with no script behind it and no payment wording in its visible or accessible name) and asks about everything else, because text cannot
prove that a charge fits a budget.

This folder is a working showcase of every layer. It is a static web app (installable, works offline) plus tools
that run the same engine file: a browser extension, an agent guard (JS API and MCP server), a compliance scanner
CLI, a tiny trained model, and a protocol for testing real language-model agents. Everything runs on the device.
The web app sets a Content-Security-Policy with `default-src 'self'` and `connect-src 'self'` (plus
`object-src 'none'`, `form-action 'none'`, `base-uri 'none'`, `frame-src 'none'`), so the browser itself refuses to
load a file from, or send a request to, any other host. No policy can stop a link the user chooses to follow; `#how`
therefore also counts, live, every file the page loaded from another host (it reads 0). The one exception is the
separate page `ai.html`, which can download the weights of a small open model (483 MB) from huggingface.co, and only
after the user taps "Download model".

Every site shown is fictional and uses a `.example` address. The audit figures are sector totals from our own audit
of 58 Belgian sites; no brand is named.

## Open it

- **Local server (recommended):** from this folder run any static server, for example
  `python -m http.server 8731`, and open `http://localhost:8731/`. The service worker, the install button, the
  share target and the screenshot reader need http(s).
- **From disk:** `index.html` also opens with a double-click. Everything works except the offline copy and the
  screenshot reader, which browsers do not allow on `file://`. Do a hard reload (Ctrl+Shift+R) after changes.
- **Phone:** host the folder on any static https host, open it, then "Install Veto" (Android) or Share, then Add to
  Home Screen (iOS). On Android, once installed from Chrome, "Share" a text or a screenshot to Veto from any app.
  iOS and Firefox do not support Web Share Target: paste or upload inside Veto there. Works from 320 px wide,
  with touch, keyboard and screen readers.
- **Browser extension:** get it from the
  [Chrome Web Store](https://chromewebstore.google.com/detail/veto/mcjdohahgkibblhaoljagjibalijgjhb) (Chrome, Edge)
  or [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/veto/) (also Android). Or download
  `downloads/veto-extension.zip` (about 0.5 MB), unzip it, open `chrome://extensions` or `edge://extensions`, turn on
  Developer mode, choose Load unpacked and pick the `veto-extension` folder. Try it on
  `cli/examples/tricky-checkout.html` (should flag) and `cli/examples/honest-booking.html` (should stay quiet), then
  on any shop. After extension changes, rebuild the ZIP: `node extension/build.mjs && node extension/pack.mjs`.
- Settings (top right): language EN/NL/FR/DE for everything Veto says, big text, calm mode (no motion), "I am under 16",
  theme. Stored in `localStorage` only.

Views. The top bar has six sections, each with its own row of views: Overview (`#home`, the X-ray of a sample
checkout), Try it (`#playground` websites, `#lens` screenshots, `#learn` spot the trick and class mode), Messages
(`#messages`), AI agents (`#agent` agent shield, `#ai` AI explainer), Businesses (`#scan` Veto Scan with the
Commitment Label, `#watch` terms watch) and Evidence (`#audit` our audit, `#lab` measured live, `#how` how it
works). `#pitch` is pitch mode, linked from the footer (full screen, `#pitch:3` opens step 3). On a phone the bar
scrolls sideways. Deep links: `#playground:parcel`, `#learn:shardfall`, `#learn:class`, `#scan:label`.

## Design

The look follows [`DESIGN.md`](DESIGN.md) (calm v2, approved 2026-12-10): white paper and near-black ink, one
ultramarine band, red only on what Veto found, thin rules instead of boxes, numbers set inside sentences, and the
X-ray on the Overview as the signature. `design/` keeps the approved reference (`calm.html`, `calm2-desktop.png`)
and its screenshots. `node test/design-lint.mjs` checks the shipped UI files against the "Never" list (tracked capitals,
pills, gradients, shadows, the v1 yellow, emoji, marketing words, em dashes, exclamation marks); an allowed
exception carries a `lint-allow: <rule> (reason)` comment on its line.

## File map

| Path | What it is |
|---|---|
| `index.html` | the page: CSP, manifest, scripts (core, scenes, data, views, `app/pwa.js`, `app/app.js` last), header, footer |
| `ai.html`, `app/ai-page.js` | the one opt-in page that can download a small open language model (own CSP: itself + huggingface.co) |
| `assets/veto.css` | design system v2, "calm, with character": one ultramarine for the band and actions, one muted red only for what Veto found (rules in `DESIGN.md`) |
| `core/veto-core.js`, `veto-html.js`, `veto-guard.js` | the engine (`Veto.analyze`: findings in P1–P8, truth gaps, true cost with the pre-selected pack, minimum cost of a commitment, one count, a stacked-pressure summary, decision and help routing), HTML reader, agent guard |
| `core/veto-sensor.js`, `veto-i18n.js`, `veto-voice.js` | live DOM sensor, marks, Veto card, pause at the pay click (with the answer line: cheapest route, minimum cost), `{ sheet: false }` for hosts that show their own panel; Veto's texts in EN/NL/FR/DE (French "tu" under 16); read aloud with on-device voices |
| `core/veto-tiny.js`, `veto-tiny-weights.js` | `Veto.tiny`: 98,310-parameter int8 text classifier, trained from scratch |
| `core/veto-msg.js` | `Veto.checkMessage`: scam, threat, sextortion, self-harm, bullying and grooming families in EN/NL/FR/DE, look-alike link checks, help routed by what is at stake, a message for someone you trust |
| `core/veto-ocr.js` | `Veto.ocr.toSnapshot`: words and boxes from text recognition into a snapshot, plus marks on the image |
| `core/veto-explain.js` | `Veto.explain`: prompt builder, grounding check (every number and quote must be in the report), fixed-text fallback |
| `core/veto-diff.js` | `Veto.diffTerms`: clause diff of two versions of terms, commitment changes (worse / better) with quotes |
| `core/veto-label.js` | `Veto.label`: the Commitment Label (JSON for agents, HTML card for people) and `verify` against the page |
| `scenes/*.js` | 10 fictional sites: 7 with tricks, 3 honest controls, each with a task and gold answers |
| `data/audit-agg.js` | audit aggregates, generated by `tools-showcase/build_audit_agg.py` |
| `data/terms-history.js` | dated fictional versions of the Nightreel+ and Mira terms for `#watch` |
| `data/pilot-results.js` | `Veto.pilot`: the real model runs (generated by `pilot/to_data.mjs`; `null` if none) |
| `data/msg-cases.js` | 129 test messages with expected verdicts (43 of them honest), used by `test/msg.test.mjs` and run live in `#lab` |
| `data/real-wording.js` | 48 short excerpts of real audit wording, brands removed, split into dev (27) and held out (21); used by `test/real-wording.test.mjs` and run live in `#lab` |
| `data/real-wording-2.js` | a second set of 200 cases, split into tune (103) and held out (97, frozen); used by `test/real-wording-2.test.mjs` |
| `data/real-results.js` | totals from a detection test and an agent pilot on saved real pages, no site names |
| `data/gloss.js`, `data/scene-en.js` | English glosses for quoted foreign text, and the words of the English demo pages |
| `app/*.js` | the 13 views, router and nav (`app.js`), icons, PWA glue (`pwa.js`), the store button (`store.js`) |
| `app/load.js`, `app/route.js` | `load.js` fetches the scripts a page needs when it needs them (the tags are written by `tools-showcase/gen-load.mjs`); `route.js` runs before drawing, so a deep link does not flash the Overview |
| `app/companion.js` | what the site adds when the visitor already has the extension |
| `app/scene-en.js` | English versions of the Dutch, French and German demo pages (words in `data/scene-en.js`) |
| `manifest.webmanifest`, `sw.js`, `icons/` | installable app, offline copy (precache list written by `icons/gen-precache.mjs`), share target |
| `vendor/ocr/` | self-hosted Tesseract.js and EN/NL/FR language data (about 13 MB), loaded only when a screenshot is checked |
| `vendor/llm/` | self-hosted Transformers.js and its WebAssembly runtime (about 27 MB), loaded only by `ai.html` |
| `samples/` | nine phone-sized fictional screenshots for `#lens`; `samples/src/` holds render sources |
| `agent/veto-mcp.mjs` | MCP server (stdio) exposing `veto_check_page` and `veto_guard_action` |
| `agent/playwright.mjs` | `guardedClick`: puts the guard in front of a Playwright agent's click |
| `cli/veto-scan.mjs` | `veto-scan` CLI for CI and compliance checks, text/JSON/Markdown output, Commitment Label |
| `extension/` | Manifest V3 extension; `build.mjs` copies the core into `extension/vendor/`; the popup has a "Check a message" box; opt-in feedback log (`lib/feedback.js`), off by default, exported by hand |
| `tools/merge-feedback.mjs` | turns exported feedback files into `data/feedback-cases.json` (misses into real-wording-style cases, false alarms into honest cases, 70% `tune` / 30% `held`); `test/feedback.test.mjs` reports pass rates only |
| `tools-showcase/` | generators: `gen-load.mjs` (script tags in `index.html`), `gen-privacy.mjs` (`privacy.html` from `extension/PRIVACY.md`), `build_audit_agg.py` (audit totals) |
| `pilot/` | real-model agent pilot: pages, protocol (JS and Python), GPU notebook, converter |
| `model/` | corpus, split, training script, metrics, model README |
| `docs/user-test/` | classroom user-test protocol, consent form (EN/NL/FR), results template |
| `test/` | engine, model, gold, message, real-wording, OCR, guard, sensor, web and extension tests (`ext-*.test.mjs`); the smoke test; the design lint |

## How the layers map

| Layer | Built from | Where you see it |
|---|---|---|
| Engine (one core) | `core/veto-core.js` + `veto-html.js` | every view, the extension, the CLI, the MCP server |
| Sensor: web pages | `core/veto-sensor.js` (live DOM), `htmlToSnapshot` (raw HTML) | `#home`, `#playground`, `#learn`, `#pitch`, the extension |
| Sensor: agent guard | `Veto.guard` + MCP server, Playwright hook | `#agent`, `#home` step log, `agent/veto-mcp.mjs`, `agent/playwright.mjs` |
| Sensor: messages | `core/veto-msg.js` | `#messages`, share target, extension popup |
| Sensor: screenshots | `vendor/ocr` + `core/veto-ocr.js` | `#lens` |
| Research sensor | Android screen capture | roadmap only (`#how`) |
| Brain 1: rules + tiny model | regex and structure rules; `Veto.tiny` as a hint layer | everywhere |
| Brain 2: optional LLM, explains only | `core/veto-explain.js` + `ai.html` | `#ai`, `ai.html` |
| Businesses | `app/scan.js`, `core/veto-label.js`, `core/veto-diff.js`, CLI | `#scan`, `#watch`, `cli/` |
| Youth and help | under-16 setting (20-second pause, French "tu", youth help lines), read aloud, pocket money; help lines by country across Europe (EU, EEA, Switzerland, UK), chosen by what is at stake, with a helpline finder where the country is unknown (in Belgium, for example, Awel 102, Écoute 103 and Child Focus 116 000) | pause, `#messages`, `#learn` (class mode) |
| Evidence | `#audit` (our data), `#lab` (live measurements), `model/metrics.json`, `pilot/` | |

## Tests

Run from this folder with Node 24, no `npm install`:

```
node --test "test/*.test.mjs" cli/veto-scan.test.mjs icons/sw.test.mjs pilot/test/pilot.test.mjs
node test/smoke.mjs                          # loads every page script in a fake window; static checks
node test/design-lint.mjs                    # DESIGN.md rules on the shipped UI files
node agent/test-mcp.mjs                      # MCP protocol and tools, real core
node cli/veto-scan.mjs cli/examples          # scanner on the two example pages
node extension/build.mjs && node extension/verify.mjs
python -m unittest discover -s pilot/test -p "test_*.py"
node tools-showcase/gen-load.mjs             # after adding or removing what a view uses: rewrites the script tags
node tools-showcase/gen-privacy.mjs          # after changing extension/PRIVACY.md
node icons/gen-precache.mjs                  # after any change to app files: rewrites the offline list in sw.js
```

(List the test files: `node --test` with no arguments also picks up `extension/test/*.js`, which are browser
harness files, not tests.) Some tests need Chrome or Edge (set `VETO_CHROME` if it is not found). The speed tests
have time limits and can fail on a busy machine.

What the tests assert on our own sets:

- **Scenes** (`test/gold.test.mjs`): 10 fictional sites, 7 with tricks and 3 honest. All gold patterns are found on
  the 7, with no false alarm on the 3.
- **Messages** (`test/msg.test.mjs`): 129 messages, each gets its expected verdict. So 0 of 43 honest messages are
  flagged and 0 of 86 risky ones are called safe.
- **Real wording** from our audit (excerpts, not whole pages, brands removed): 27 of 27 on the dev half the rules
  were written against. On the held-out half, 17 of 21 (5 of 8 tricks re-found, 12 of 13 honest excerpts left alone).
- **Second real-wording set**, held-out half (`data/real-results.js`): 9 of 30 tricks caught, 66 of 67 honest
  lines left alone.
- **Common shop wording** (rules of 22 December 2026): on 298 pressure sentences kept apart from the ones the rules
  were written from, 210 caught, against 134 before. English only, and both parts come from the same kind of shops.
  The sentences are from [ec-darkpattern](https://github.com/yamanalab/ec-darkpattern) (Apache-2.0), which builds on
  [dark-patterns](https://github.com/aruneshmathur/dark-patterns). We used them to find missing wording families and to
  measure; none of the sentences is in this repository, and the small model was not trained on them.

The first two are consistency checks on text we wrote, not accuracy claims about the open web. `#lab` runs these
checks live in the browser.

## Honest status per layer

| Layer | Status | Known limits |
|---|---|---|
| Engine | Built, tested on fictional page fixtures in EN/NL/FR/DE and on real wording | Rules, not understanding: new wording families need new rules (second held-out wording set: 9 of 30 tricks). |
| Web showcase | Built; 13 views, installable, offline copy, share target | About 3 MB of unminified JS in all without the model weights, loaded as needed; far over the contract's 250 KB target. |
| Live sensor and pause | Built; pause at the pay click with the answer line, read aloud, pocket-money line | Tested in Chromium. Not yet checked by hand in Safari or Firefox. |
| Message check | Built; 129 own test messages pass | Rules on our own wording; real forwarded messages not yet tested. A "no known warning signs" answer is not a guarantee. |
| Screenshot check | Built; runs Tesseract on the device, with EN/NL/FR language data | Misreads remain on small or stylised text. |
| AI explainer | Prototype | A 483 MB download (graphics-chip version); needs a recent desktop browser. The model only rewords; the rules decide. |
| Agent guard + MCP server | Built; scripted agent in `#agent`, MCP server passes its protocol test | The arena's agent is a scripted policy, labelled as a simulation. Under a money rule (a spending limit, "do not buy", "no subscription", "no extras") the guard allows only actions it can tell are not purchases and asks about the rest (saying what it read); it blocks only on sure evidence. |
| Real-model agent pilot | Built and run: 1,890 runs of 4 open models, in `Veto.pilot`; a later pilot with commercial models on saved real pages, in `data/real-results.js` | The open-model pilot used small models on 9 of our fictional pages. Both pilots are small. |
| Scanner, label, terms watch | Built; CLI, Commitment Label with verify, terms diff | Static HTML only; not legal advice. The terms history is fictional. |
| Browser extension | On the Chrome Web Store and Firefox Add-ons; run in desktop Chrome and in Firefox on an Android phone | Edge and Safari not tested. About 1.2 MB of unminified JS per page. Runs in every frame; the toolbar popup reports the top frame. |
| Tiny model | Internal held-out accuracy 0.819, macro-F1 0.815 (387 of our own phrases); on 88 real lines macro-F1 0.626 | Small corpus written by us and revised after error analysis; a hit is a hint, not a verdict. |
| Audit | Real data, 58 sites, 51 scored, sector totals only | A snapshot in time (6 December 2026). |
| Roadmap | Shown in `#how` as Built now / Prototype / Research per pillar | Nothing on the roadmap is presented as built. No partner or advisor is confirmed yet. |

## How this was built

The team designed Veto: the idea, what it should and should not do, the audit and its rubric. AI coding assistants
wrote much of the code, under our review. Every number in the showcase is produced by code in this repository or read
from a file in it. The audit's first
pass was done by an AI assistant in a browser and checked by a person. `#how` says the same on the page.
