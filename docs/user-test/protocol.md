# Mini user test: "Spot the trick" before and after Veto

A 15-minute session per person, run with the Class mode in `#learn:class`. Written before the test, so the
measures and the analysis are fixed in advance and cannot be chosen after we see the data.

## 1. Goal

Find out, in a small and honest way, whether one short round with Veto's reveal changes how many tricks
a person spots on an unfamiliar page.

Questions:

1. Do participants find a larger share of the tricks in round 2 than in round 1?
2. Do they mark fewer honest things as tricks in round 2 (fewer wrong marks)?
3. Does their confidence in spotting tricks change (1 to 5, before and after)?
4. Would they use a tool like Veto (yes / maybe / no)?

This is a pilot to test the method and the tool. It is not evidence that Veto works in general (see section 9).

## 2. Participants

- **8 to 10 adult students (18 or older)**, volunteers.
- Not team members, and not people any team member grades, supervises or depends on (no pressure to say yes).
- No other selection criteria. Write down only the number of people who took part, not who they were.

**Minors do not take part in this test.** Testing with pupils under 18 comes later, only through an NGO partner
that works with schools, with the school's approval, written consent from a parent or guardian, the pupil's own
agreement, and a separate protocol reviewed by that partner (and an ethics committee if we publish). Class mode
can be used in a normal lesson without collecting anything; that is not research and needs no result lines.

## 3. Consent and data

- Before starting, each participant reads the short consent text in their language (`consent.md`, EN/NL/FR)
  and says yes out loud or ticks the box on a paper copy. Nobody signs with a name.
- Participants can stop at any moment without giving a reason. A stopped session is not recorded.
- **No personal data is collected.** No names, e-mail addresses, student numbers, ages, photos, audio, screen
  recordings or device details. The only record is the result line from Class mode: date, a random three-word
  code, the order (A/B), the interface language, counts, times and the optional answers.
- The session code is made on the participant's device and is not linked to them anywhere. We keep no list that
  connects codes to people. A participant who wants their row removed tells us their code before the deletion date
  (section 8); we then delete that row.
- The app itself stores nothing and makes no network requests; the result line exists only on screen until the
  participant copies it to the facilitator.
- Check with your faculty whether this kind of anonymous, low-risk pilot needs ethics review there. If results are
  to be published beyond the challenge, ask for that review first.

## 4. Material

- One laptop or phone per participant, with the showcase open at `#learn:class`.
- One facilitator laptop with `results-template.csv` (offline, not a shared cloud sheet).
- Printed `consent.md` in EN, NL and FR.
- **The site pair is fixed for the whole test**: Site X = *Shardfall Arena* (game shop), Site Y = *Mira* (companion
  app). Both are in English. If most participants prefer not to read English, choose one other pair of trick sites
  before the first session and keep it for everyone. Note that the sites have a different number of tricks (when we
  tried Class mode in Chrome on 10 December 2026, at laptop and at phone width, Veto counted 8 tappable tricks on
  Shardfall Arena and 10 on Mira), which is why we compare shares, not raw counts.

## 5. Counterbalancing

Half of the participants play order **A** (Shardfall Arena, then Mira) and half play order **B** (Mira, then
Shardfall Arena). Assign by arrival: participant 1 gets A, participant 2 gets B, participant 3 gets A, and so on.
With 10 people that gives 5 and 5. This keeps one site being easier from looking like learning.

## 6. Procedure (15 minutes)

| Time | Step | Facilitator says or does |
|---|---|---|
| 0:00 to 2:00 | Consent, setup | Hand over the consent text. Then: "This is a test of the tool, not of you." Set the order (A or B). The participant answers the confidence question (optional). |
| 2:00 to 6:00 | Round 1, no hints | "Mark everything on this page that you think is trying to push you. Press *Done: reveal* when you are finished." Stop at 4 minutes. |
| 6:00 to 9:00 | Reveal | The participant reads what Veto marked and what they missed. The facilitator does not explain or coach beyond the screen. |
| 9:00 to 13:00 | Round 2, no hints | Same words as round 1. Stop at 4 minutes. |
| 13:00 to 15:00 | After | Confidence question again, the would-use question (both optional). The participant copies the result line and gives it to the facilitator, who pastes it into `results-template.csv`. Short debrief: thank them, mention that every site was fictional, and point to the help contacts on the page (Child Focus 116 000, suspicious@safeonweb.be) in case the topic touched something real. |

Use the same words with everyone. Do not show the trick cards before round 1. Do not tell people how many tricks
there are (Class mode hides the hint button).

## 7. Measures

All come from the result line (columns in `results-template.csv`).

| Measure | Column(s) | Use |
|---|---|---|
| Share of tricks found, round 1 and 2 | `round1_found / round1_total`, `round2_found / round2_total` | primary |
| Wrong marks per round | `round1_wrong`, `round2_wrong` | secondary |
| Confidence before and after, 1 to 5 | `confidence_pre`, `confidence_post` | secondary |
| Would use | `would_use` (yes / maybe / no) | secondary |
| Time per round, seconds | `round1_seconds`, `round2_seconds` | context only |

"Found" means the participant marked an element that Veto's engine flags as part of a trick. The answer key is
the engine itself, so a trick Veto misses can never be "found", and a real trick the participant sees but Veto does
not flag counts as a wrong mark. Report this limit next to every number.

## 8. How to aggregate

Do this once, after the last session, and on a fixed date (write it here before the test: `____-__-__`). After
that date rows can no longer be withdrawn, and the raw CSV is deleted once the summary below is written.

1. Remove any row a participant asked to withdraw (by code), and any incomplete row (one round missing).
2. Per row, compute `p1 = round1_found / round1_total` and `p2 = round2_found / round2_total`, and `d = p2 - p1`.
3. Report:
   - n, and how many in order A and order B;
   - every row's `p1`, `p2` and `d` as a dot plot (no codes shown), plus the median `d` and its range;
   - how many participants improved, stayed the same, or got worse;
   - the same, split by order A and B, and the median share found per site (this shows whether one site is easier);
   - median wrong marks in round 1 and round 2;
   - confidence: median before and after, and how many went up, stayed the same, went down (only rows with both answers);
   - would-use: counts of yes, maybe, no and not answered.
4. Optional: a Wilcoxon signed-rank test on `d`, reported as exploratory, with the exact p-value and n. Do not
   report it without the counts above.
5. Write the summary in plain words and put the date, n and the limits (section 9) on the same page as the numbers.

## 9. What we can and cannot claim with n = 10

We **can** say, if the data shows it:

- "In a pilot with N adult students, M of N found a larger share of the tricks on the second site than on the
  first, after one reveal with Veto (median change: X percentage points)."
- "Wrong marks went from A to B (medians)." "Confidence went up for K of N."
- "Participants could use Class mode without help in 15 minutes" (if true), and what confused them.

We **cannot** say:

- that Veto improves people's ability to spot tricks in general, or that the effect lasts (there is no delayed test);
- anything about teenagers, older people or other groups: these were adult students;
- that the change is caused by Veto: there is no control group, and people may simply do better on a second try
  (practice, more attention). Counterbalancing deals with one site being easier, not with practice;
- that people would actually use Veto: "would use" is a stated intention;
- any precise effect size: with 10 people, one person more or less changes the result a lot.

## 10. Next step (not now)

A stronger test adds a control group that plays two rounds without the reveal, a retest a week later, more
participants, and pages participants did not see in the showcase. With minors, only as described in section 2.

## 11. Session log (fill in, no personal data)

| Date | Facilitator (team role, not name) | Participants (count) | Order A / B | Stopped early (count) | Problems noticed |
|---|---|---|---|---|---|
| | | | | | |
