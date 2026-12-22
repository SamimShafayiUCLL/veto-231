# Veto for your browser

The same Veto engine that runs in the showcase, the agent guard and the CI scanner, packed as a Manifest V3
browser extension. It reads the page you are on, inside that tab, and marks the tricks before you pay, sign up
or click. When a page plays fair, Veto stays quiet.

- **Same core, not a copy of the idea.** `build.mjs` copies `../core/*.js` byte for byte into `vendor/` and
  records a SHA-256 for each file in `vendor/SOURCES.json`. `verify.mjs` checks the copies still match.
- **What it asks for:** two permissions, `storage` (your settings, a short-lived list of sites where you pressed
  "Hide", and the opt-in feedback log) and `activeTab` (so the toolbar button can ask the open tab what Veto found).
  It also runs a content script on every `http` and `https` page, in all frames, so it can read those pages. No
  background process and no web-accessible resources. What Veto draws is part of the page, so a page can notice it.
- **Nothing leaves the tab.** See [PRIVACY.md](PRIVACY.md). The opt-in feedback log (below) only writes to local storage. The popup and settings page run under
  `connect-src 'none'`, so the browser itself refuses any network request from them.
- **EN, NL, FR, DE** for everything a user sees, following the browser language until you pick one.

## What it does on a page

The extension is on the [Chrome Web Store](https://chromewebstore.google.com/detail/veto/mcjdohahgkibblhaoljagjibalijgjhb)
and on [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/veto/).

1. Waits until the page has loaded and the browser is idle, and until the tab is actually visible.
2. Takes a snapshot of the visible page with `Veto.sensor.snapshot` (text, controls, prices, fine print).
3. Recognises **commit moments**: payment, sign-up and cancel pages (URL words, button labels such as
   "Pay", "Bestelling plaatsen", "Résilier mon abonnement", card-number fields). It tags those buttons as
   group `pay` or `cancel`, so the core's checkout rules (stacked pressure at a payment moment leads to a pause)
   work on any website, not only on our fictional scenes. See `lib/commit.js`.
4. Runs `Veto.analyze` with your settings (language, under-16 mode).
5. Only if something is found, mounts `Veto.sensor.mount` over the page: highlighter marks, margin notes,
   the Veto card and, when pressure stacks up at a payment, the pause. You can always continue. The pause is a strong
   prompt, not a lock: it holds the step you pressed (and only if you pressed it), repeats it exactly once you continue, asks again if
   the price, your choices or the address changed, and sends nothing if it cannot repeat it exactly. A page that acts on its own,
   or keeps removing Veto's note, cannot be stopped by an extension; the popup says when Veto lost its place.
   On a clean payment or cancel page it shows one small, collapsible note instead: the fine-print X-ray
   (price, renewal, minimum term, how to cancel) and what the page does not say.
6. Re-checks when the page really changes: debounced, at most once every 2 seconds, never while the tab is
   hidden. A ticking countdown is not a change (digit-only edits are ignored). Heavy pages are re-checked less
   often, and pages that take over 400 ms to read are checked once and then only when you ask.

**Frames.** A frame narrower than 240 px or lower than 120 px stops early and is never read (`lib/frame.js`). A
larger child frame shows something only when it asks for money or data itself, or shows a scam sign.

**Hide.** "Hide" is remembered per site for 60 minutes (`lib/settings.js`, key `hidden`): the card starts closed up
on the next page of that site. A scam sign or a pause still opens in full.

**Veto's own website.** There the extension reads the page but draws nothing until the visitor hands an example
over. It tells that page, and no other, what state it is in and what it read (`content.js`, `HOME`;
`../app/companion.js`).

**Pages that teach about tricks.** A bank's "how to recognise fraud" page that quotes a scam SMS, a consumer article with a
mock-up of a countdown, a lesson about pre-ticked boxes: what they quote is not what they do. The sensor reads an example region
apart: `<blockquote>`, `<q>`, `<figure>`, `<pre>`/`<code>`/`<samp>`, `role="img"`/`"figure"`, an element whose `aria-label`, heading
or caption names an example, sample, demo, screenshot or "how to recognise ..." (EN/NL/FR/DE), a decorative (`aria-hidden`)
mock-up whose class says so, and anything with the open opt-in attribute `data-veto-example` ("for pages that teach about
tricks; Veto still checks anything that asks you for money or data"; `data-veto-example="false"` switches a region off). Tricks
found only in such regions are not page findings: the report gets `examples: { count, codes }`, and `kind: 'teaches'` when
nothing outside them is a trick. The popup then shows one calm line ("This page shows examples of tricks (3). Nothing here asks
you to pay or log in.") with "Show the examples", which outlines the regions in the ink colour. There is no card on the page.
A page cannot hide behind this: a region that holds a card, password, IBAN, PIN or one-time-code field, a live pay or sign-in
button or a live "Pay here" link is not an example, and when anything outside the regions asks for money or data (such a field,
or a pay / buy / order / subscribe button) nothing is exempt at all.

**Check a message.** The popup also has a "Check a message" box. Paste a text, chat or e-mail, or select text
on the page and press the button that takes the selection: the content script hands over the selected text only then,
never from a form field, and only while Veto is on for that page. The popup runs `Veto.checkMessage`
(`vendor/veto-msg.js`, the same file as the showcase's Message check; up to 8,000 characters) and shows the verdict,
the quotes, risky links (read as text, never opened), what to do now and help contacts. `veto-msg.js` is loaded by
the popup only, never injected into pages. No extra permission: this is not a right-click menu, because that would
need a background script and two more permissions.

**Feedback log (opt-in).** Settings, "Help improve Veto", off by default. While it is on, "Not a trick here" (popup and
the card on the page) and a small "Veto missed a trick" button in the popup (it takes the text you selected on the page, and
an optional trick type) each save one note in local storage, at most 2,000, oldest first out (`lib/feedback.js`). A note holds
the domain, the wording, what Veto said or you picked, the language and the day; e-mail addresses, phone numbers, IBANs,
card numbers, runs of 6 or more digits and web-address paths are blanked first, and form fields are never read. Nothing is
sent: the settings page has "Export feedback" (a `veto-feedback-YYYY-MM-DD.json` made in the page, so no `downloads`
permission) and "Delete all" (with an in-page confirm step). Put exported files in one folder, and
`node tools/merge-feedback.mjs <folder or files>` (run from the folder above this one) turns them into
`data/feedback-cases.json`: misses become real-wording-style cases (70% `tune`, 30% `held`, by a hash of the wording), false alarms
become honest cases that must stay clean. `test/feedback.test.mjs` reports the pass rates and checks the schema; the cases are
not part of any floor yet. The "missed" action is a popup button, not a right-click menu, so no `contextMenus` permission.

## Build

```sh
cd extension
node build.mjs     # vendor the core, sync the manifest's script list, draw the icons
node verify.mjs    # a few hundred static and end-to-end checks; exit code 0 = good
```

Node 18 or later, no `npm install`. Run `build.mjs` again whenever `../core` changes (`verify.mjs` warns
when a vendored file is older than its source). `node pack.mjs` makes the store packages and the website ZIP.

Tests are in `../test/ext-*.test.mjs` (from the folder above: `node --test "test/ext-*.test.mjs"`); those that
need a browser use Chrome or Edge.

## Try it without installing

`test/harness.html` opens any showcase scene as if it were the website in the tab, runs the real content
script on it (the manifest's files in order, apart from `lib/frame.js`) and shows the real popup beside it, wired through an
in-memory stand-in for the extension APIs (`test/stub.js`). Open it straight from disk in Chrome or Edge:

```
extension/test/harness.html?scene=wayline&lang=nl          # add &pause=0, &minor=1, &mode=card
extension/test/options-harness.html?lang=fr               # the settings page
```

The `test/` folder is not referenced by the manifest; leave it out of a store package.

## Load it

**Chrome, Edge, Brave, Opera (version 116 or later)**
1. Open `chrome://extensions` (Edge: `edge://extensions`).
2. Switch on **Developer mode**.
3. **Load unpacked** and pick the `extension` folder.
4. Pin Veto to the toolbar. Tabs that were already open need one reload.

**Firefox (140 or later; Firefox for Android 142 or later)**
1. Open `about:debugging#/runtime/this-firefox`.
2. **Load Temporary Add-on...** and pick `extension/manifest.json`.
3. Temporary add-ons are removed when Firefox closes. For a permanent install, use Firefox Add-ons (link above).
4. If Veto does nothing, open `about:addons`, Veto, Permissions, and allow access to websites.

**Safari (macOS, iOS, iPadOS)**
Safari runs Web Extensions inside an app wrapper. On a Mac with Xcode (or with the App Store Connect web packager,
which needs the paid Apple Developer Program):
```sh
xcrun safari-web-extension-packager extension --app-name Veto --bundle-identifier example.showcase.veto
```
Build and run the generated Xcode project, then enable Veto in Safari, Settings, Extensions (on macOS,
first allow unsigned extensions in the Develop menu). The same project has an iOS target; Safari on iPhone and
iPad supports Web Extensions since iOS 15.

## Mobile: what is honest to claim

- **What we ran:** the extension ran in desktop Chrome, and in Firefox on an Android phone (the team's own
  phone, as a temporary install with `web-ext run -t firefox-android`). We have not tested Edge, Safari or
  Chrome on Android. It uses only APIs that Firefox for Android and Safari on iOS support (content scripts,
  `storage`, `activeTab`, an action popup, an options page). The popup and the on-page notes are built for 320 px
  wide screens and 44 px touch targets.
- **Firefox for Android** installs signed add-ons from addons.mozilla.org, where Veto is published.
- **Safari on iOS** needs the Xcode wrapper above and an Apple developer account to install on a real phone.
- **Chrome on Android and iOS, and most in-app browsers, do not run extensions at all.** On those phones the
  route is the showcase web app (any browser) or, on the roadmap, a share-sheet "check this page" app that
  runs the same core.
- The content scripts are about 1.2 MB of unminified JavaScript per page, about 130 KB of it the tiny model's
  weights. Minifying would cut the size; we have not done it.
- We have not measured battery or speed on phones. The tests hold the core to under 10 ms per fictional page on a laptop;
  the popup shows the real time for every page.

## Files

| File | What it is |
|---|---|
| `manifest.json` | MV3 manifest: two permissions, content scripts on `http` and `https` pages in all frames, strict CSP, Firefox id, `Alt+Shift+V` shortcut |
| `lib/frame.js` | the first content script: marks a frame too small to show anything, so the rest stop at once |
| `content.js` | the content script: snapshot, commit moments, analyse, mark up, re-check, answer the popup |
| `lib/commit.js` | commit-moment detection (pure, unit-tested in `verify.mjs`) |
| `lib/strings.js` | every word the user sees, in EN, NL, FR, DE |
| `lib/settings.js` | the settings model: defaults, validation, per-site off switch, the feedback switch |
| `lib/feedback.js` | the opt-in feedback log: privacy scrub, entries, 2,000 cap, export document (unit-tested in `test/feedback.test.mjs`) |
| `lib/dom.js` | DOM helpers (no `innerHTML`) and the stroke icons |
| `popup.html`, `popup.js` | toolbar popup: verdict, tricks, broken promises, fine-print X-ray, true cost, help, quick settings |
| `options.html`, `options.js` | settings page: all settings, sites where Veto is off, privacy, live view of storage, engine self-test |
| `ui.css` | the showcase design tokens (Chrome 116 safe: no `light-dark()`) |
| `vendor/` | the shared core, copied by `build.mjs`, with `SOURCES.json` hashes |
| `icons/` | 16/32/48/128 px PNGs drawn by `build.mjs`, plus the SVG mark |
| `_locales/` | name and description in EN, NL, FR, DE for the browser's extension list |
| `build.mjs`, `verify.mjs` | build and self-check (Node built-ins only) |
| `pack.mjs` | makes the store packages in `dist/` and the website ZIP in `../downloads/` |
| `lab/`, `lib/lab.js` | an internal test build, not part of the store packages |
| `test/` | browser harness: a scene as the open tab, the real content script and popup, an API stand-in |

## Settings

| Setting | Default | Effect |
|---|---|---|
| Veto on all sites | on | off = Veto reads nothing anywhere |
| Veto on this site | on | per-site switch in the popup; the list is in the settings page |
| Language | browser language | EN, NL, FR or DE for notes, the card, the pause, the popup |
| I am under 16 | off | passes `context.minor` to the core: stricter pause and youth help lines for your country (for example Child Focus 116 000 in Belgium) |
| Pause before risky payments | on | off = the pause becomes a note; you are never blocked either way |
| How Veto shows what it finds | automatic | notes only, card only, or both always |
| Where the Veto card sits | automatic | the side with fewer marks, or a chosen corner |
| Animations | on | off = still |
| Stay quiet where nothing costs money | on | hurry, extras and fees count only on pages with a price, a payment field or a buy, sign-up or cancel step |
| Country for help lines | automatic | read on the device (language region, time zone), or pick a country |
| Help improve Veto | off | keep a local feedback log (see above); export and delete from the settings page |

## Known limits

- Runs in every frame (Chrome and Firefox both let a content script into cross-origin frames), each frame on its own: a frame is read, shown
  and held on its own, and frames never exchange text. The toolbar popup reports the top frame only; a frame smaller than 240 x 120 px is
  left alone. A child frame tells the top frame only that it is there, so the popup can count it. A payment field drawn by a closed shadow root, or inside a browser-controlled widget, is still out of reach.
- Pages already open when Veto is installed need a reload (no `scripting` permission, on purpose).
- The core detects patterns in EN, NL, FR and DE. Other languages get structural checks only
  (pre-ticked boxes, button prominence, hidden reject options).
