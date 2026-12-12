# Veto browser extension: privacy

Short version: **Veto reads the page in your tab, in your tab. It sends nothing. It stores only your settings.**

## What Veto processes

When a page loads (and when it changes), the content script reads what that page shows you: the visible text,
the buttons, links, checkboxes and their labels, prices, and fine print on the page. It needs this to find
pressure tricks, pre-ticked extras, hidden fees and promises the fine print breaks.

It does not read form fields you type into (it only notes that a card-number field exists, to recognise a
payment page), cookies, passwords, your history, other tabs, or anything outside the page you are looking at.
It does not run in sub-frames, so embedded payment forms from card processors are never read.

When you open the popup, it asks the page for the text you have selected, if any, to fill the "Check a message"
box. That text stays in the popup, is checked there, and is gone when the popup closes.

## Where

Only inside the tab, in the extension's isolated world (the page cannot see or reach Veto's code or data).
There is no server. There is no background process: Veto has no service worker at all. The toolbar popup asks
the open tab for a summary over the browser's internal extension messaging; that message never leaves the
browser.

The popup and the settings page run under this Content Security Policy, set in `manifest.json`:

```
script-src 'self'; object-src 'none'; connect-src 'none'; base-uri 'none'; form-action 'none'
```

`connect-src 'none'` means the browser itself refuses any network request from those pages. The content
script contains no network code; `node verify.mjs` checks every script in the extension, including the
vendored core, for `fetch`, `XMLHttpRequest`, `WebSocket`, `sendBeacon` and `EventSource`, and fails if it finds one.

## What is stored

One entry, `settings`, in `chrome.storage.local` (`browser.storage.local` in Firefox and Safari), on this
device only. It is not synced to your account.

| Field | Example | Why |
|---|---|---|
| `enabled` | `true` | Veto on or off everywhere |
| `lang` | `"nl"` | language of notes, card, pause and popup |
| `minor` | `false` | "I am under 16": stricter pause and youth help lines |
| `pauseScreen` | `true` | whether the pause before risky payments is shown |
| `mode` | `"auto"` | how findings are shown |
| `dock` | `"br"` | where the card sits: `auto` or a corner of the window |
| `motion` | `true` | animations on or off |
| `notTricks` | `["shop.example|countdown"]` | findings you marked "not a trick" on a site (site and finding type only, max 500) |
| `pausedHosts` | `["news.example"]` | sites where you switched Veto off (host names only, max 500) |

Nothing about the pages you visit is stored: no URLs, no findings, no counts, no timestamps. What Veto found
on a page lives in that tab's memory and is gone when you leave the page.

The settings page shows the complete contents of Veto's storage, read live, and has a button to erase it.
Removing the extension removes the storage too.

## What a website can notice

Like any extension that draws on a page, Veto's marks are elements in the page, so a site's own scripts could
notice that marks were added. Veto adds nothing to a page where it finds nothing (apart from one small note on payment and
cancel pages), so on most fair pages there is nothing to notice. Veto exposes no files or messages to websites (no web-accessible resources, no external messaging).

## What is transmitted

Nothing. No analytics, no crash reports, no update pings of our own, no remote configuration, no remote
code. (Your browser's own extension update check is the browser's, not Veto's, and only applies to store
installs.) For Firefox the manifest declares `data_collection_permissions: { required: ["none"] }`.

## Permissions and why

| Permission | Why |
|---|---|
| `storage` | to keep the settings above |
| `activeTab` | so the toolbar button can read the open tab's address and ask that tab what Veto found |
| content script on all sites | Veto has to read a page to check it. Browsers list this as "read and change data on all websites". Veto changes a page only by adding its own layer of marks (in a shadow root on top of the page) and never sends what it reads anywhere |

## Children

Veto has an "I am under 16" setting. It changes how strongly Veto pauses and which help lines it shows
(Child Focus, 116 000, in Belgium). It does not collect anything about the child, and it is a setting, not an
age check.

## Contact

This is a student challenge project, not a published product. Questions go to the team through the challenge.
