# Veto browser extension: privacy

Short version: **Veto reads the page you are on without it ever leaving your tab. It sends nothing. It stores your settings, for an hour the name of a site where you pressed Hide, and, only if you switch it on, a small feedback log that stays on your device until you export or delete it yourself.**

## What Veto processes

When a page loads (and when it changes), the content script reads the words of that page: its text, the buttons,
links, checkboxes and their labels, prices and fine print, also fine print that is folded away or hidden from view,
because that is where a promise is often taken back. It needs this to find pressure tricks, pre-ticked extras, hidden
fees and promises the fine print breaks.

It does not read form fields you type into (it only notes that a card-number field exists, to recognise a
payment page), cookies, passwords, your history, other tabs, or anything outside the page you are looking at.
It also runs inside embedded frames of a page (an embedded payment form, for example): each frame is checked on its own, on your
device, frames never share text with each other, and very small frames (ad slots, buttons) are skipped. The rule about form fields
is the same in a frame: what you type is not read.

One exception, at the moment a form is submitted while a purchase pause is armed: to decide whether that form carries card data, Veto looks at
whether any field in it holds something shaped like a card number (13 to 19 digits that pass the card checksum). It checks this in memory,
gets a yes or no, and keeps nothing: the value is never stored, logged, sent or shown, and it is not part of any report or of the feedback log.

The popup reads the text you have selected on the page only when you press its "Use the text I selected on the page" button (opening the
popup reads nothing), to fill the "Check a message" box. That text stays in the popup, is checked there, and is gone when the popup closes. With the feedback log on
(see below) the popup also has a "Veto missed a trick" button that asks the page for the selection the same way.
Text inside a form field is never read for it.

## Where

Only inside the tab, in the extension's isolated JavaScript world: the page's own scripts cannot read Veto's variables or its
stored data. Veto does add its card and highlights to the page, so a page can notice that they are there; the card's contents sit
in a closed shadow root that page scripts cannot read. There is no server. There is no background process: Veto has no service worker at all. The toolbar popup asks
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

An entry `settings`, in `chrome.storage.local` (`browser.storage.local` in Firefox and Safari), on this
device only. It is not synced to your account. Two more entries can exist beside it: `hidden` and `feedback`, both described below.

| Field | Example | Why |
|---|---|---|
| `enabled` | `true` | Veto on or off everywhere |
| `lang` | `"nl"` | language of notes, card, pause and popup |
| `minor` | `false` | "I am under 16": stricter pause and youth help lines |
| `pauseScreen` | `true` | whether the pause before risky payments is shown |
| `mode` | `"auto"` | how findings are shown |
| `dock` | `"br"` | where the card sits: `auto` or a corner of the window |
| `motion` | `true` | animations on or off |
| `quiet` | `true` | money tricks (hurry, extras, fees, hard to leave) only count on a page with something at stake: a price, a payment field, a buy, sign-up or cancel step |
| `country` | `"auto"` | whose help lines to show: `auto` (read on the device from the language region and time zone, never sent anywhere) or a country code you chose |
| `feedbackLog` | `false` | whether the opt-in feedback log below is on (it is off until you switch it on) |
| `notTricks` | `["shop.example|countdown"]` | findings you marked "not a trick" on a site (site and finding type only, max 500) |
| `pausedHosts` | `["news.example"]` | sites where you switched Veto off (host names only, max 500) |
| `v` | `1` | which version of this list it is, so an update can read an older one |

Apart from four exceptions, each of which starts with something you press, nothing about the pages you visit is stored: no URLs,
no findings, no counts, no times. What Veto found on a page lives in that tab's memory and is gone when you leave the page. The
exceptions: `pausedHosts` (the host names of sites where you switched Veto off), `notTricks` (a site and a finding type you marked
"not a trick"), `hidden` (below), and the feedback log below, which is off until you switch it on.

`hidden`: when you press Hide on Veto's card, Veto notes that site's name and the time (at most 50 sites), so the card stays closed
on the next pages of that site. A note stops counting after 60 minutes, is deleted the next time Veto runs on a page after that, and
all of them are deleted when you switch Veto off or erase your settings.

The settings page shows the contents of Veto's storage, read live (the feedback log is listed in its own section),
and has a button to erase the settings and the `hidden` notes. Removing the extension removes the storage too.

### The feedback log ("Help improve Veto", off by default)

A second entry, `feedback`, in the same local storage. It exists only if you switch on "Help improve Veto" in the
settings page. While it is on, each tap on "Not a trick here" or "Veto missed a trick" adds one note (at most 2,000;
the oldest drop out first):

| Note | Fields |
|---|---|
| a false alarm ("Not a trick here") | `host`, `code`, `pattern`, `quote` (the sentence or button text Veto pointed at, at most 300 characters), `severity`, `stake`, `lang`, `date`, `extVersion` |
| a miss ("Veto missed a trick") | `host`, `quote` (the text you selected, at most 500 characters), `kind` (the trick type you picked, or empty), `found` (the codes Veto found on that page, nothing else), `lang`, `date`, `extVersion` |

`host` is the registrable domain only (the last two labels of the site's name, three for names like `shop.co.uk`), so a subdomain that could name a school or an employer is never kept. `date` is the day (YYYY-MM-DD), no time. Before a note is saved, these are blanked in the
quote: e-mail addresses, phone numbers, IBANs, card-like numbers, national ID numbers (for example a Belgian national
number, a Swiss AHV number or a German tax ID), any run of six or more digits, long letter-and-digit
codes, and the path, query and any user name or password of a web address (the host stays). Veto never saves the full
URL, the page's HTML, anything typed into a form, or text selected inside a form field, or a selection that reaches across one. The scrub cannot know a
name or a street in ordinary sentences, so read the file before you hand it over: the settings page lists the
saved notes, and the export is plain JSON.

Nothing is sent. "Export feedback" makes a file (`veto-feedback-YYYY-MM-DD.json`) inside the settings page and your
browser saves it like any download; you decide whether to give it to anyone. "Delete all" removes every note.
Switching the log off stops new notes but keeps the saved ones until you delete them.

## What a website can notice

Like any extension that draws on a page, Veto's marks are elements in the page, so a site's own scripts could
notice that marks were added. Veto adds nothing to a page where it finds nothing (apart from one small note on payment and
cancel pages), so on most fair pages there is nothing to see. Veto exposes no files to websites (no web-accessible resources) and takes no instructions from them.

When you open the popup, an embedded frame in which Veto shows something says so to the page around it with one fixed message
(`veto: frame`, nothing else), so the popup can tell you that such a frame is there. The page could see that message too.

When you tick a box on a page yourself, Veto leaves a marker in that site's own session storage: a name that starts with
`veto.touched:`, the path of the page, and the value `1`. It tells Veto, after the page reloads, that a tick was your own choice and not
the site's. The site can see that marker. It holds nothing you typed, and the browser deletes it when you close the tab.

There is one website that Veto does talk to, inside your browser:
https://samimshafayiucll.github.io/veto-231/ (Veto's own). On that site the extension draws nothing until you ask it to take over an example, and it tells the page that it is installed, its version, its
language, whether it is switched on, and what it read on that page: how much text and how many controls, how long it took, which tricks
it found, and whether it would pause. The page uses this to show you what your extension can do. It is not sent or stored, and it
does not include your other settings, such as the under-16 setting or your country. Every other website is told nothing.

## What is transmitted

Nothing. No analytics, no crash reports, no update pings of our own, no remote configuration, no remote
code. (Your browser's own extension update check is the browser's, not Veto's, and only applies to store
installs.) For Firefox the manifest declares `data_collection_permissions: { required: ["none"] }`. That stays true
with the feedback log: the notes never leave the device by themselves; the only way they go anywhere is a file you
export and pass on yourself.

## Permissions and why

| Permission | Why |
|---|---|
| `storage` | to keep the settings and the `hidden` notes above and, if you switch it on, the feedback log |
| `activeTab` | so that, when you press the toolbar button, Veto can read the address of the open tab: to name the site, to switch Veto off there, and to say so when it cannot run on that page |
| content script on all sites | Veto has to read a page to check it. Browsers list this as "read and change data on all websites". Veto changes a page only by adding its own layer of marks (in a shadow root on top of the page) and never sends what it reads anywhere |

## Children

Veto has an "I am under 16" setting. It changes how strongly Veto pauses and which help lines it shows: the
child help line and the scam desk of your country. It does not collect anything about
the child, and it is a setting, not an age check.

## Contact

Veto is a student project for the Sopra Steria International Student Challenge 2026–27. It is published free of charge
in the Chrome Web Store and Firefox Add-ons by the student team that made it. Questions about this policy, or something Veto
got wrong: open a report at https://github.com/samimshafayiucll/veto-231/issues (a public page: leave out names, addresses and
order numbers), or use the support contact on Veto's store page.
