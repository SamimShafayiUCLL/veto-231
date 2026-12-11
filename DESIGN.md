# Veto design rules v2: calm, with character (approved 2026-12-10)

The user's verdict on v1: low contrast, cluttered, "looks like one of those fraudulent dark-pattern websites", "very clear that Claude made it". v2 fixes that. Reference: `design/calm.html` + `design/calm2-desktop.png` (approved direction) and `assets/veto-v2.css` (the system). Every view, the Veto overlay and the extension UI must follow this file.

## The idea
Veto is the calm one in the room. The fictional shops are loud on purpose; Veto is quiet, exact and kind. The signature is the **X-ray**: the page as it presents itself next to the page as Veto reads it. Character comes from one strong ultramarine band, the X-ray interaction, numbers set inside sentences, and real UI snippets used as illustrations. Not from decoration.

## Never
- Pills, chips, badges, tags with borders or fills. Status is a word (`.status built`), not a capsule.
- Uppercase or letter-spaced labels, "kicker"/eyebrow lines above headings, monospace labels.
- Emoji, sparkles, decorative icons, icon-in-a-circle, icon grids. Icons only where they are a control (e.g. a close ×, play) and always with text.
- Gradients, glows, coloured shadows, glass, rounded cards with drop shadows. Shadows only on the pause sheet.
- Stat-card rows (big number in a box × 3/4), numbered step cards (1/2/3 in boxes), feature-tile grids. Use sentences with bold numbers (`.say`), plain tables and prose columns.
- Yellow highlighter, multiple accent colours. Red (`--find`) appears ONLY on what Veto found. Ultramarine (`--brand`/`--act`) for the band, buttons, links, selected states. Green only for "nothing found".
- Marketing copy: "seamless", "powerful", "unlock", "revolutionize", "AI-powered", "cutting-edge", rhetorical questions as headings, triplets for rhythm, em dashes, exclamation marks, "Not X, but Y" constructions. Repeating "nothing leaves your device" in every block (say it once per page, where it matters).
- Walls of text. If a section needs more than ~120 words, it needs a table, a figure or a `<details>`.

## Always
- One family (Atkinson Hyperlegible Next), weights 400/600/700. h1 28–38px (52px only in the Overview band), h2 21–25px, body 17px, small 14–15px. Nothing under 13px.
- Black on white / light on neutral dark. Contrast ≥ 4.5:1 for all text, ≥ 3:1 for UI boundaries. Check both themes.
- Thin rules (1px `--rule`) to separate; `.panel` (flat `--sub` background, square corners) for a grouped aside; `.frame` for fictional sites.
- The working thing first. Page head = h1 + one lede sentence (≤ 35 words) + the thing. Explanations after.
- Copy: plain sentences a 14-year-old understands. Headings state the point ("22 of 51 sites put pressure on you", not "Key findings"). Sources in `.src` small print right under the claim.
- Controls: 44px targets, real buttons, labels, keyboard, visible focus (ultramarine ring). Segmented choices are `.choice` (underlined words), toggles are `.check` checkboxes.
- Phones first: one column under 640px, nothing wider than the screen, the nav scrolls sideways.

## Information architecture (6 sections)
Top nav: **Overview · Try it · Messages · AI agents · Businesses · Evidence**. Each section can have a `.subnav` row of views. Hash ids stay the same.

| Section | Views (subnav) |
|---|---|
| Overview | `#home` |
| Try it | `#playground` "Websites" · `#lens` "Screenshots" · `#learn` "Spot the trick" |
| Messages | `#messages` |
| AI agents | `#agent` "Agent shield" · `#ai` "AI explainer" |
| Businesses | `#scan` "Veto Scan" (includes the Commitment Label) · `#watch` "Terms watch" |
| Evidence | `#audit` "Our audit" · `#lab` "Measured live" · `#how` "How it works" |
Footer: Pitch mode, the browser extension, privacy, the challenge line, "All shops shown are fictional".

## The Veto overlay (core/veto-sensor.js, extension, lens)
- Marks: a 2px `--find` outline around the flagged element (4px offset, 3px radius), plus a small numbered marker (20px circle, red, white number) at its top-left corner outside the element. No fills, no wobble, no hand-drawn loops, no margin notes on the page.
- Card ("Before you continue"): `.panel`-like sheet with h3, an ordered `.found` list with red numbers matching the markers (title in 600 weight, one plain sentence, the question in italic), "Claim vs fine print" as two quotes with a red left rule between, the true total line (`Ticket without the extras … €19.99`), then a quiet footer (timing, "checked on this device", Read aloud, Ask someone, Report it as text links). On phones a bottom sheet with a handle; on desktop docked to the side of the frame, not floating over content.
- Pause: white sheet, a large plain countdown number (no ring animation), one question, two buttons ("Take me back" primary, "Continue anyway" secondary, disabled until 0), help contacts as text lines. Calm, never red.
- Nothing found: one line, "Veto checked this page. Nothing found." in `--ok`.

## Fictional sites
They keep their own pushy look (that is the point), but always inside `.frame` with the URL line and "fictional site" on the right. On Overview, show them small; Veto's calm card is the hero.
