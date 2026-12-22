# veto-scan

Find dark patterns in your own HTML before your customers, an inspector or an AI agent does.

`veto-scan` runs the same Veto core engine as the showcase and the browser extension, on the command line. Point it at a built site and it reads every `.html` and `.htm` page: buttons, defaults, prices, and the fine print marked with `data-veto-terms`. For each finding it prints the quote it is based on, the EU rule it may conflict with, and a concrete fix.

- **No dependencies.** One file, Node built-ins only. Node 18 or later; tested on Node 24.
- **Offline.** Pages are read as text and never executed or uploaded.
- **Fast.** Per-page timing is printed with every run, so you can check this yourself.

> Not legal advice. The rule references show where a finding *may* conflict with the law. Whether it does depends on facts outside the HTML (is the timer real, is the stock count live, is your site an online platform). Check with counsel.

## Get it

Veto is in a public repository: <https://github.com/SamimShafayiUCLL/veto-231>. Clone it and run the commands below from its root.

## Usage

```sh
node cli/veto-scan.mjs <file-or-dir...> [options]
```

| Option | Values | Default | Meaning |
|---|---|---|---|
| `-f`, `--format` | `text`, `json`, `md` | `text` | Readable table, machine-readable JSON, or Markdown for a pull request or job summary. |
| `--fail-on` | `flag`, `pause`, `high` | none | Exit with code 1 when any page reaches the threshold (see below). Without it, the scan only reports. |
| `-l`, `--lang` | `en`, `nl`, `fr`, `de` | `en` | Language of the finding titles and explanations. Rule references stay in English. |
| `--minor` | | off | The audience includes children. Adds UCPD Annex I point 28 to buying-pressure findings. |
| `--platform` | | off | The pages are part of an online platform (marketplace, social network, app store). Adds DSA Art. 25 where it applies. |
| `--country` | two letters, such as `AT` or `BE` | none | Names that country's scam desk and, where Veto has them, adds its national articles (today: Belgium). Without it only the EU acts are cited, as put into national law in your country. |
| `--no-color` | | colour on a terminal | Plain output. `NO_COLOR` is honoured too. |
| `--label` | | off | Write a Commitment Label next to each page: `<page>.veto-label.json` and `<page>.veto-label.html`. `--lang` sets the card's language. |
| `--business` | name | none | Business name printed on the label. |
| `--verify-label` | `<file>` | none | Check a published label (JSON) against every page scanned. Any mismatch exits 1; a label nothing contradicts but whose claims the page cannot all confirm (unverifiable) exits 3 and is never reported as matching; a page that could not be scanned exits 2 and is never reported as matching. |
| `-h`, `--help` | | | Usage. |
| `-v`, `--version` | | | Tool, engine and Node versions. |

Folders are scanned recursively, in name order. `node_modules`, `.git` and other dot folders are skipped, and symlinked folders are not followed. A file over 10 MB is reported as an error rather than scanned.

`--label` names the files from the page name without its extension, so `page.html` and `page.htm` in one run are refused before anything is written, and `--label` together with a `--verify-label` file that the same run would write is refused too (verify a label that is published somewhere else).

Text and Markdown output is cleaned of terminal escape sequences, bidirectional and other control characters that came from the pages or file names, and file names are written as Markdown code spans. JSON output escapes bidirectional characters as `\uXXXX`.

The character set is read the way a browser reads it: byte order mark, then `<meta charset>` or `http-equiv`, else UTF-8, and windows-1252 when the bytes are not valid UTF-8.

### Not readable

A page is reported as **Not readable**, never as Clear, when it is empty, binary or cannot be decoded, is an app shell (an empty container that scripts fill in) or has almost no visible text and no controls. No Commitment Label is written for it, `--verify-label` does not confirm a label against it, and the run exits 2. Scan the rendered page instead: in the browser, choose Inspect, copy the outer HTML of the `<html>` element and save it to a file. Redirect stubs with nothing on them count as not readable too, so leave them out of the scanned folder.

### Thresholds

| `--fail-on` | Fails when a page has |
|---|---|
| `flag` | any finding or truth gap |
| `pause` | a decision that would pause a person before paying (stacked pressure at a payment moment, or a safety finding) |
| `high` | pressure level `high` |

### Exit codes

| Code | Meaning |
|---|---|
| `0` | Everything scanned; no page reached the threshold (or no `--fail-on`). |
| `1` | At least one page reached the `--fail-on` threshold, or `--verify-label` found a line on the label that the page contradicts. |
| `2` | Usage error, no HTML found, the core engine is missing, a file could not be scanned or a page is not readable (with `--verify-label`, a page that could not be checked against the label counts). A run with errors always exits 2, because its results are incomplete. |
| `3` | `--verify-label` only: no page contradicts the label, but the label makes claims the pages give nothing to confirm (a line the page never states, or a detail inside a line such as a renewal period or a minimum total). That is not a match: each claim is listed as unverifiable in text, JSON (`labelCheck.unverifiable`, `labelCheck.verified`, `summary.labelUnverified`) and Markdown. A mismatch (`1`) or an error (`2`) in the same run takes precedence. |

## Examples

Two fictional pages ship in `cli/examples/`:

- `tricky-checkout.html`: an outdoor shop checkout with a countdown, a scarcity claim, two pre-ticked extras, a service fee that appears only at the last step, a guilt-worded decline link, a "cancel anytime" claim contradicted by a 12-month minimum term in the footnote, a support "person" who is a bot, and contact behind a login.
- `honest-booking.html`: a pottery class booking with one price, an unticked optional extra, an even cookie choice and plain terms. A good engine reports it as clear.

```sh
# readable report
node cli/veto-scan.mjs cli/examples

# Markdown, Dutch finding texts
node cli/veto-scan.mjs cli/examples --format md --lang nl > veto-report.md

# JSON for your own tooling
node cli/veto-scan.mjs cli/examples/tricky-checkout.html --format json > veto.json

# fail when any page reaches high pressure
node cli/veto-scan.mjs ./dist --fail-on high; echo "exit $?"
```

### JSON shape

```text
{
  tool, version, engine, options: { failOn, lang, minor, platform, country },
  files: [{
    file, bytes, ms, engineMs, error, status, notReadable, thresholdReached,
    summary: { score, level, stacked, findings, truthGaps, counts, patterns, action, pauseSeconds, maxSeverity, quotesVerified },
    findings: [{ pattern, code, stake, severity, title, explain, evidence, elementIds, rules: [{ id, cite, status, url }], fix }],
    truthGaps: [{ kind, claim, fact, explain, rules, fix }],
    report            // the full engine report, unchanged
  }],
  summary: { files, scanned, clean, withFindings, errors, notReadable, findings, truthGaps, thresholdReached, failOn, totalMs, avgMs, maxMs, exitCode },
  disclaimer
}
```

`status` on a rule is `law` (in force), `guidance` (authorities' reading, not binding text), `upcoming` (not law yet) or `note`.

## The Commitment Label

A nutrition label, but for commitments. For each page Veto fills one fixed format: price with everything included, billing period, minimum term, notice to cancel, fee to leave early, auto-renewal, how to cancel (channels and steps), a person to contact, and the game-money rate if there is one. Every line carries the sentence it comes from, word for word, and says when that sentence is only in the fine print. Truth gaps and related findings show up as warnings on the line they concern.

```sh
node cli/veto-scan.mjs ./dist/plans.html --label --business "Your brand" --lang nl
# writes ./dist/plans.veto-label.json and ./dist/plans.veto-label.html
```

- **JSON** (`"schema": "veto-commitment-label/0.1"`): publish it at `/.well-known/veto-label.json`, so an AI agent acting for a customer can read the commitments without parsing the page. Each line is `{ status: stated|not_stated|not_applicable, value, quote: { quote, source }, finePrintOnly, ok, warnings[] }`; `summary` is one plain sentence in EN, NL, FR and DE.
- **HTML**: a self-contained black-and-white card (its own styles, no script) to show next to the sign-up button or to print.

Written labels are skipped when the folder is scanned again. A label with warnings means the page and its fine print disagree: fix the page, not the label.

`--verify-label` reads a published label and checks each line against the page: a label that says "cancel online" while the terms say "by phone only", a shorter minimum term, "no fee" against an early-termination fee, "does not renew" against an auto-renewal clause, a wrong game-money rate, a commitment left off the label, or a quote that is not on the page. A claim the page gives nothing to check (a whole line, or a detail inside a supported line such as a renewal period or a minimum total) is listed as unverifiable, not passed as a match. In code: `Veto.label.fromReport(report, { business, snapshot })` and `Veto.label.verify(label, snapshotOrHtml)` in `core/veto-label.js`.

## Tests

```sh
node --test cli/veto-scan.test.mjs test/label.test.mjs
```

Argument parsing, file collection, exit codes and the rule map are tested on their own; the end-to-end test on `cli/examples` runs when the core engine is present.

## In CI

`github-action.example.yml` is a ready-to-copy GitHub Actions workflow: it builds the site, runs `node cli/veto-scan.mjs ./dist --fail-on high` on every pull request, and always writes the Markdown report to the job summary. Any CI that runs Node works the same way; the exit code is the contract. The workflow fetches Veto at a pinned commit; if that fails, the job stops with its own message and exit code 2, so a missing tool never looks like a finding.

## Helping the scanner read your pages

Veto works on plain HTML, but four attributes make it exact. They are harmless to leave in production.

| Attribute | Example | Use |
|---|---|---|
| `data-veto-terms` | `<footer data-veto-terms="terms">` | Marks fine print (`terms`, `footnote`, `faq`), so truth gaps can compare the page with it. |
| `data-veto-group` | `data-veto-group="addon"` | Names what a control is for: `consent`, `addon`, `plan`, `cta`, `cancel`, `pay`, `nav`. |
| `data-veto-id` | `data-veto-id="pay"` | A stable id, so findings point to the same element across builds. |
| `data-veto-layer` | `data-veto-layer="3"` | How many clicks deep a control is, when it lives on another screen. |

## Where the rule map lives

The mapping from findings to rules, the fixes and the Markdown writer are in `app/scan.js` and shared with the `#scan` view of the showcase, so the web report and the CLI always agree. The CLI loads the engine from `../core/` (`veto-core.js`, `veto-html.js`); set `VETO_CORE_DIR` to point it at another copy of the core.

Rules referenced: Unfair Commercial Practices Directive 2005/29/EC, Consumer Rights Directive 2011/83/EU, GDPR (EU) 2016/679 with EDPB Guidelines 05/2020 on consent, Digital Services Act (EU) 2022/2065 Art. 25, e-Commerce Directive 2000/31/EC Art. 5, AI Act (EU) 2024/1689 Art. 50, the CPC Network key principles on in-game virtual currencies (21 March 2025), the Belgian Code of Economic Law Book VI (only with `--country BE`), and the Digital Fairness Act proposal COM(2026) 1100 of 11 November 2026 (not law yet).
