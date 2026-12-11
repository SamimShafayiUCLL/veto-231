"""Build showcase/data/audit-agg.js from the real Veto audit, aggregates only.

Reads (read-only):
  ../audit_merged.csv                    one row per site: status, P1..P8, shots, notes, gated
  ../Veto_Audit_and_Challenge_HQ.xlsx    only the Site ID and Sector columns of the Audit_Log sheet
Writes:
  data/audit-agg.js                      sets Veto.audit = {...} (also module.exports in Node)

What leaves this script: counts per pattern, per sector and overall, the method and its limits,
and six hand-written anonymised examples. No brand names, no domains, no site ids, no notes.
Every example carries an "anchor": a short substring that must appear in the private audit
notes, so an example cannot drift away from what was actually recorded. The anchors are checked
here and are NOT written to the output.

Usage:  python -I tools-showcase/build_audit_agg.py     (from the showcase folder or anywhere)
"""
import csv
import json
import re
import sys
import zipfile
import xml.etree.ElementTree as ET
from pathlib import Path

HERE = Path(__file__).resolve().parent
SHOWCASE = HERE.parent
ROOT = SHOWCASE.parent
CSV_PATH = ROOT / "audit_merged.csv"
XLSX_PATH = ROOT / "Veto_Audit_and_Challenge_HQ.xlsx"
OUT_PATH = SHOWCASE / "data" / "audit-agg.js"

PATTERNS = ["P1", "P2", "P3", "P4", "P5", "P6", "P7", "P8"]
PATTERN_NAMES = {
    "P1": "Fake or unverified urgency",
    "P2": "Pre-ticked extras or drip pricing",
    "P3": "Asymmetric choice or confirmshaming",
    "P4": "Opaque virtual currency",
    "P5": "Cancellation friction",
    "P6": "No opt-out of addictive loops",
    "P7": "Hidden human or bot masking",
    "P8": "Stacked pressure at payment",
}
PATTERN_RULE = {  # the scoring rule as applied (AUDIT_PROTOCOL.md), shortened
    "P1": "Scarcity or viewer claims with no basis, or a countdown that resets. A timer that runs to a real deadline scores 0.",
    "P2": "A paid extra selected by default, or a mandatory fee whose amount only appears at checkout.",
    "P3": "Declining takes 2 or more clicks or is hidden, guilt wording, or re-confirming the cheaper option you already chose.",
    "P4": "Items priced in coins or gems with no euro value, or pack sizes that force a leftover balance.",
    "P5": "Cancelling needs a call or chat or 4+ screens, or no renewal reminder while signing up takes 3 clicks or fewer.",
    "P6": "Autoplay, infinite scroll, streaks or nag pop-ups on by default with no single switch to turn them off.",
    "P7": "An undisclosed bot, or no human path (phone, e-mail, form) on the public help pages.",
    "P8": "2 or more pressure cues on the same screen as a payment or data step.",
}

# Expected totals (from STATUS.md / the Excel dashboard). The script reports a mismatch, it never forces.
EXPECTED = {
    "sites": 58, "scored": 51, "atLeast1": 22, "atLeast2": 4, "gated": 17,
    "P1": (3, 43), "P2": (3, 34), "P3": (5, 47), "P4": (6, 9),
    "P5": (5, 21), "P6": (2, 4), "P7": (1, 23), "P8": (1, 40),
}

# Hand-written, anonymised. "anchor" is checked against the private notes and never exported.
EXAMPLES = [
    {
        "anchor": "Based on a 6-month minimum term",
        "who": "A major streaming service",
        "kind": "truth gap",
        "tags": ["P5"],
        "claim": "No extra costs. Cancel at any time.*",
        "claimLang": "en",
        "fact": "The asterisk leads to a footnote: the plan is based on a 6-month minimum term, and cancelling only takes effect after it.",
        "lesson": "An asterisk on a promise is a reason to read the footnote before you pay.",
    },
    {
        "anchor": "Cancel your membership without fees or penalties",
        "who": "A meal-delivery membership",
        "kind": "truth gap",
        "tags": ["P5"],
        "claim": "Cancel your membership without fees or penalties",
        "claimLang": "en",
        "fact": "The membership terms add a condition: within 48 hours of the next payment you can only cancel by contacting support, and monthly payments are non-refundable.",
        "lesson": "The headline promise and the terms were written for different readers.",
    },
    {
        "anchor": "Je zit nergens aan vast",
        "who": "A creative-software subscription",
        "kind": "truth gap",
        "tags": ["P5"],
        "claim": "Je zit nergens aan vast",
        "claimLang": "nl",
        "translation": "You are not tied to anything (no strings attached)",
        "fact": "The legal subscription terms: cancel after 14 days and you pay 50% of the remaining annual contract.",
        "lesson": "A yearly plan billed monthly is still a yearly plan.",
    },
    {
        "anchor": "Adolescents over the age of 14",
        "who": "A CS2 case-opening site (paid random rewards)",
        "kind": "youth risk",
        "tags": ["P3"],
        "claim": "If you continue to use this site, you consent to our use of cookies.",
        "claimLang": "en",
        "fact": "The cookie banner offers only ‘Accept all’, with no reject option. The terms admit users from age 14 with a parent-supervised account; we found no 18+ notice on the pages we read.",
        "lesson": "Random paid rewards for 14-year-olds, and no way to say no to tracking.",
    },
    {
        "anchor": "4 clicks to reject",
        "who": "A low-price marketplace",
        "kind": "pattern",
        "tags": ["P3"],
        "claim": None,
        "claimLang": None,
        "fact": "Accepting cookies took 1 click. Refusing took 4, across two stacked banners, and the ‘legitimate interest’ switches were already on.",
        "lesson": "When no costs four times as much effort as yes, most people say yes.",
    },
    {
        "anchor": "1 cent per Bit",
        "who": "A live-streaming platform",
        "kind": "pattern",
        "tags": ["P4"],
        "claim": None,
        "claimLang": None,
        "fact": "Its tipping currency costs about 1.6 cents per unit in the smallest pack, while its help page says creators typically receive 1 cent per unit. Pack sizes also leave odd balances.",
        "lesson": "A private currency hides how much of your money reaches the person you meant to support.",
    },
]

M = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
R_NS = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"
PKG_REL = "{http://schemas.openxmlformats.org/package/2006/relationships}"


def col_letters(ref):
    return "".join(ch for ch in ref if ch.isalpha())


def read_sectors(xlsx_path):
    """Return {site_id: sector} from the Audit_Log sheet. Opens the file read-only."""
    with zipfile.ZipFile(xlsx_path, "r") as z:
        shared = []
        if "xl/sharedStrings.xml" in z.namelist():
            ss = ET.fromstring(z.read("xl/sharedStrings.xml"))
            shared = ["".join(t.text or "" for t in si.iter(M + "t")) for si in ss.findall(M + "si")]
        wb = ET.fromstring(z.read("xl/workbook.xml"))
        rid = None
        for sh in wb.iter(M + "sheet"):
            if sh.get("name") == "Audit_Log":
                rid = sh.get(R_NS + "id")
        if rid is None:
            raise SystemExit("Audit_Log sheet not found in workbook")
        rels = ET.fromstring(z.read("xl/_rels/workbook.xml.rels"))
        target = next(r.get("Target") for r in rels.iter(PKG_REL + "Relationship") if r.get("Id") == rid)
        target = target.lstrip("/")
        path = target if target.startswith("xl/") else "xl/" + target
        sheet = ET.fromstring(z.read(path))

    def cell_value(c):
        t = c.get("t")
        if t == "inlineStr":
            return "".join(x.text or "" for x in c.iter(M + "t"))
        v = c.find(M + "v")
        if v is None or v.text is None:
            return ""
        return shared[int(v.text)] if t == "s" else v.text

    header_cols, sectors = None, {}
    for row in sheet.find(M + "sheetData").findall(M + "row"):
        cells = {col_letters(c.get("r")): cell_value(c) for c in row.findall(M + "c")}
        if header_cols is None:
            inv = {v.strip().lower(): k for k, v in cells.items() if isinstance(v, str)}
            if "site id" in inv and "sector" in inv:
                header_cols = (inv["site id"], inv["sector"])
            continue
        sid = (cells.get(header_cols[0]) or "").strip()
        sector = (cells.get(header_cols[1]) or "").strip()
        if re.fullmatch(r"S\d+", sid) and sector:
            sectors[sid] = sector
    if header_cols is None:
        raise SystemExit("Audit_Log header row with 'Site ID' and 'Sector' not found")
    return sectors


def read_rows(csv_path):
    with open(csv_path, encoding="utf-8-sig", newline="") as fh:
        return list(csv.DictReader(fh))


def score(v):
    v = (v or "").strip()
    return int(v) if v in ("0", "1") else None


def main():
    rows = read_rows(CSV_PATH)
    sectors = read_sectors(XLSX_PATH)
    problems = []

    missing = [r["id"] for r in rows if r["id"] not in sectors]
    if missing:
        problems.append(f"{len(missing)} CSV rows have no sector in Audit_Log")

    sites = len(rows)
    scored_rows = [r for r in rows if r["status"].strip() == "AI Scored" or r["status"].strip() == "Human Verified"]
    scored_ids = {r["id"] for r in scored_rows}
    no_data = sites - len(scored_rows)

    pat = {p: {"hits": 0, "observed": 0} for p in PATTERNS}
    dist = {}
    at1 = at2 = gated = partial = provisional = review_changes = 0
    for r in scored_rows:
        n = 0
        for p in PATTERNS:
            s = score(r[p])
            if s is not None:
                pat[p]["observed"] += 1
                pat[p]["hits"] += s
                n += s
        dist[n] = dist.get(n, 0) + 1
        at1 += n >= 1
        at2 += n >= 2
        gated += r.get("gated", "0").strip() == "1"
        notes = r.get("notes", "")
        partial += notes.startswith("[Partial")
        provisional += "provisional" in notes.lower()
        review_changes += notes.count("[REVIEW:")

    # Human contact, per scored site. The protocol makes gated and a P7 score mutually exclusive
    # (gated -> P7 is N/A), so the four groups add up to the scored total; checked below.
    contact = {"gated": 0, "publicHuman": 0, "noHumanOrBot": 0, "notChecked": 0}
    for r in scored_rows:
        if r.get("gated", "0").strip() == "1":
            contact["gated"] += 1
        elif score(r["P7"]) == 0:
            contact["publicHuman"] += 1
        elif score(r["P7"]) == 1:
            contact["noHumanOrBot"] += 1
        else:
            contact["notChecked"] += 1
    if sum(contact.values()) != len(scored_rows) or contact["gated"] != gated:
        problems.append(f"contact groups do not add up: {contact}")

    shots = sum(len([s for s in r.get("shots", "").split(";") if s.strip()]) for r in rows)
    dates = sorted({r["date"].strip() for r in scored_rows if r["date"].strip()})

    # Per sector, in order of first appearance in the CSV.
    order, per = [], {}
    for r in rows:
        sec = sectors.get(r["id"], "Unknown sector")
        if sec not in per:
            order.append(sec)
            per[sec] = {"name": sec, "sites": 0, "scored": 0, "atLeast1": 0, "atLeast2": 0, "gated": 0,
                        "patterns": {p: {"hits": 0, "observed": 0} for p in PATTERNS}}
        d = per[sec]
        d["sites"] += 1
        if r["id"] not in scored_ids:
            continue
        d["scored"] += 1
        n = 0
        for p in PATTERNS:
            s = score(r[p])
            if s is not None:
                d["patterns"][p]["observed"] += 1
                d["patterns"][p]["hits"] += s
                n += s
        d["atLeast1"] += n >= 1
        d["atLeast2"] += n >= 2
        d["gated"] += r.get("gated", "0").strip() == "1"
    sector_list = sorted((per[s] for s in order), key=lambda d: (-d["sites"], d["name"]))

    # Check every example against the private notes (scored rows only). Anchors are not exported.
    examples = []
    for ex in EXAMPLES:
        hits = [r for r in scored_rows if ex["anchor"] in r.get("notes", "")]
        if not hits:
            problems.append(f"example anchor not found in notes: {ex['anchor']!r}")
            continue
        out = {k: v for k, v in ex.items() if k != "anchor" and v is not None}
        # A pattern tag is only kept if that pattern was actually scored 1 on the site.
        kept = [t for t in ex.get("tags", []) if score(hits[0].get(t)) == 1]
        dropped = [t for t in ex.get("tags", []) if t not in kept]
        if dropped:
            print(f"note: example {ex['who']!r}: tag(s) {dropped} not scored 1 on that site, dropped")
        out["tags"] = kept
        out["sector"] = sectors.get(hits[0]["id"], "")
        examples.append(out)

    # Compare with expected totals; report, never force.
    got = {"sites": sites, "scored": len(scored_rows), "atLeast1": at1, "atLeast2": at2, "gated": gated}
    for k, v in got.items():
        if EXPECTED[k] != v:
            problems.append(f"{k}: computed {v}, expected {EXPECTED[k]}")
    for p in PATTERNS:
        if EXPECTED[p] != (pat[p]["hits"], pat[p]["observed"]):
            problems.append(f"{p}: computed {pat[p]['hits']}/{pat[p]['observed']}, expected {EXPECTED[p][0]}/{EXPECTED[p][1]}")

    data = {
        "version": 1,
        "source": "Veto audit, December 2026: audit_merged.csv (scores) + Audit_Log sector column. Aggregates only.",
        "dateRange": {"from": dates[0] if dates else None, "to": dates[-1] if dates else None},
        "sites": sites,
        "sectorCount": len(sector_list),
        "scored": len(scored_rows),
        "noData": no_data,
        "atLeast1": at1,
        "atLeast2": at2,
        "gated": gated,
        "screenshots": shots,
        "partial": partial,
        "provisional": provisional,
        "reviewChanges": review_changes,
        "contact": contact,
        "patternsPerSite": [{"patterns": k, "sites": dist[k]} for k in sorted(dist)],
        "patterns": {p: {"name": PATTERN_NAMES[p], "rule": PATTERN_RULE[p], **pat[p]} for p in PATTERNS},
        "sectors": sector_list,
        "examples": examples,
        "method": [
            {"who": "Team", "what": "Chose the sites: services that teenagers, students and families in Belgium use, in 9 sectors. Set the 8-pattern rubric and the hard rules below before scoring started."},
            {"who": "AI assistant in a browser", "what": "Did the first pass: opened each site from a Belgian home connection, logged out, read the public pages, help centre and terms, scored P1 to P8 against the rubric and quoted the exact on-screen text in its notes. Screenshots were saved as evidence."},
            {"who": "Review", "what": "Before publishing, the scores were checked against the rubric, the quoted text and the screenshots. That review changed 2 scores to N/A because the evidence did not meet the rules: one rested on a web-search summary, the other on prices that were never seen in euro."},
            {"who": "Hard rules", "what": "No accounts created, no logins, no personal data typed (at most a town or postcode), no purchases: every flow stopped at the first screen that needed login or personal data. Cookie banners were refused wherever a refuse option existed, and the clicks it took were counted."},
        ],
        "methodNote": "In our tracker every scored site is still labelled ‘AI scored’; a second, fully independent human re-check of all 408 cells is planned and not done yet.",
        "limits": [
            "Small sample: 58 sites chosen by hand to cover sectors young people use. It is not random, so it cannot estimate a rate for the Belgian web as a whole.",
            "One point in time: all sites were visited on the same day, logged out, from one Belgian connection. Sites change often.",
            "Observed-only denominators: a pattern is counted only where it could be checked. Virtual currency, for example, exists on 9 of the 51 scored sites, so its rate is out of 9.",
            "N/A is neither a hit nor a miss. It means the step was not reachable or does not apply (for example, no subscription in the flow).",
            "Probably an undercount: without logging in, in-app purchases, checkout steps and in-app cancellation were often out of reach.",
            "Present or absent only: the rubric does not grade how severe a pattern is.",
        ],
        "brandsHidden": "Article 12 of the challenge rules forbids content that could harm the reputation of named companies. We therefore publish sector totals only. The site list, notes with exact quotes and screenshots stay with the team.",
    }
    # Fill the method placeholders with the computed values.
    cells = data["scored"] * len(PATTERNS)
    data["methodNote"] = data["methodNote"].replace("408", str(cells))
    data["method"][0]["what"] = data["method"][0]["what"].replace("in 9 sectors", f"in {len(sector_list)} sectors")
    data["limits"][0] = data["limits"][0].replace("58 sites", f"{sites} sites")
    data["limits"][2] = data["limits"][2].replace("on 9 of the 51", f"on {pat['P4']['observed']} of the {len(scored_rows)}").replace("out of 9.", f"out of {pat['P4']['observed']}.")

    # Guard: nothing brand-like may leave. Fail on any site id or domain-looking string.
    blob = json.dumps(data, ensure_ascii=False)
    leaks = re.findall(r"\bS\d{2}\b|\b[\w-]+\.(?:com|be|nl|fr|net|org|tv|io|eu)\b", blob)
    if leaks:
        raise SystemExit(f"refusing to write: identifiers in output: {sorted(set(leaks))}")

    js = (
        "/* Veto audit: aggregates only. Generated by tools-showcase/build_audit_agg.py; do not edit by hand.\n"
        "   No brand names, domains or site ids. Source: the team's December 2026 audit of " + str(sites) + " sites. */\n"
        "(function (root, data) {\n"
        "  if (typeof module === 'object' && module.exports) module.exports = data;\n"
        "  else { root.Veto = root.Veto || {}; root.Veto.audit = data; }\n"
        "})(typeof globalThis !== 'undefined' ? globalThis : this, "
        + json.dumps(data, ensure_ascii=False, indent=1)
        + ");\n"
    )
    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUT_PATH.write_text(js, encoding="utf-8")

    print(f"wrote {OUT_PATH.relative_to(SHOWCASE)} ({len(js.encode('utf-8'))} bytes)")
    print(f"sites {sites}, scored {len(scored_rows)}, no data {no_data}, sectors {len(sector_list)}")
    print(f">=1 pattern {at1}, >=2 {at2}, contact gated {gated}, screenshots {shots}, dates {dates}")
    print("patterns: " + ", ".join(f"{p} {pat[p]['hits']}/{pat[p]['observed']}" for p in PATTERNS))
    print(f"contact: {contact}")
    print(f"patterns per site: {dist}; partial {partial}; provisional {provisional}; review changes {review_changes}")
    for s in sector_list:
        print(f"  {s['name']}: sites {s['sites']}, scored {s['scored']}, >=1 {s['atLeast1']}, gated {s['gated']}")
    if problems:
        print("MISMATCHES / PROBLEMS:")
        for p in problems:
            print("  - " + p)
        return 1
    print("all expected totals match")
    return 0


if __name__ == "__main__":
    sys.exit(main())
