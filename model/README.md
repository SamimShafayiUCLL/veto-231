# Veto's tiny brain

A small text classifier that runs inside the page, on any phone, with no network. It reads one short phrase (a button, a banner, a timer label, a line of fine print, an SMS) and says which kind of pressure it carries, if any:

| label | what it means | example |
|---|---|---|
| `urgency` | time pressure: deadlines, countdowns, "today only" | "Aanbieding eindigt over 09:59" |
| `scarcity` | quantity or crowd pressure: "only 2 left", "12 people are looking" | "Plus que 2 en stock" |
| `confirmshaming` | the way out is worded to make you feel stupid, guilty or unkind | "No thanks, I prefer paying full price" |
| `reassurance_claim` | a broad soothing claim the fine print often narrows: "cancel anytime*", "no commitment" | "Jederzeit kündbar*" |
| `coercion` | threats, forced choices, impersonation, secrecy: "pay or your parcel is returned", "don't tell your parents" | "Uw account wordt geblokkeerd als u niet meteen verifieert" |
| `neutral` | everything else, including honest text that shares words with the classes | "Delivery in 2 days", "Nee, bedankt" |

`reassurance_claim` means "check this against the fine print", not "this is a lie". Veto's rule engine (`core/veto-core.js`) does that check; the tiny brain only points at the claim.

The rule engine is what decides. The tiny brain is a second opinion, useful for wording the rules do not know yet. If the weights file is missing, `Veto.tiny.score()` returns `null` and Veto runs on rules alone.

## What it is, exactly

- **Model:** multinomial logistic regression (6 classes) over hashed features. Nothing pre-trained, no embeddings, no third-party data. Trained from scratch by `model/train.mjs` with Node built-ins only.
- **Features:** lowercase, accents stripped, every digit becomes `0` (so "09:59" and "23:12" look alike), word unigrams and bigrams, character 2-4 grams inside each word (weight 0.25), plus two shape flags: a clock pattern (`12:34`) and SHOUTING. Hashed into 16,384 buckets with a sign bit, L2-normalised.
- **Size:** 98,310 parameters, int8 with one scale per class (bias stays float). `core/veto-tiny-weights.js` is 132,216 bytes, base64 included.
- **Speed:** 50 to 120 µs per phrase measured by `test/tiny.test.mjs` on the laptop it was built on (a busy machine; the budget is 300 µs). The weights are decoded once, on the first call.
- **One tokeniser:** the feature code lives only in `core/veto-tiny.js`. `train.mjs` requires that file, so training and the browser can never drift apart.

## The data

`model/corpus.jsonl`: 1,941 labelled phrases written for this project (EN 685, NL 549, FR 509, DE 198): urgency 248, scarcity 222, confirmshaming 219, reassurance_claim 235, coercion 212, neutral 805. Each line has `id`, `text`, `label`, `lang`, `source` and, for 277 neutral lines, `hard: true`.

- `source: "handwritten"` (1,875): written from scratch.
- `source: "audit-inspired"` (66): wording adapted from the notes of our own audit of 58 Belgian sites (`../audit_merged.csv`), with every brand name removed.
- **Hard negatives** are neutral lines built to look like a class: "Order before 22:00 for next-day delivery", "Only members can comment", "Nee, bedankt", "You must be 13 or older to create an account", "Free delivery on orders over €50". A model that learned "a number means scarcity" fails these.

Edit the sources in `model/corpus-src/<label>.txt` (one `lang|text` per line; `lang*` = audit-inspired, `lang!` = hard negative), not the `.jsonl`.

No phrase is copied from the demo scenes in `scenes/`. `test/tiny.test.mjs` checks this. It fails if any corpus phrase of 3+ words appears verbatim in a scene, so the Lab measures generalisation and not memory. Phrases that came from the build contract's own examples were removed for that reason.

## How it was evaluated

1. Near-duplicates are merged first: two phrases that tokenise identically ("Only 2 left" / "Only 7 left") count as one (4 removed).
2. **Split:** stratified 80/20, decided by a seeded hash of each phrase's normalised text (`model/split.mjs`). 1,550 train, 387 held out. That membership is frozen in `model/split-frozen.json`; a new phrase goes by a fixed hash threshold, so adding phrases never moves an old one between the two parts (`test/split-frozen.test.mjs`). Before 15 Dec the split was rank-based, which did not guarantee this; the frozen file is exactly the split the shipped model was measured on.
3. **Choices** (feature set, L2 strength, class balancing) were made by 5-fold cross-validation on the training part only (`node model/train.mjs --sweep`). The held-out part played no role in them.
4. The shipped int8 model is scored once on the held-out part, through the same `Veto.tiny.score()` the browser calls. The test suite recomputes that number and checks it against `metrics.json`.

### Results (`model/metrics.json`, trained 2026-12-10): an internal evaluation

The held-out part is our own phrases, and the corpus was revised between rounds after reading errors (see below), so these are internal numbers, not an untouched test. Translations of a phrase can sit on both sides of the split (the split is by phrase, not by phrase family).

| | value |
|---|---|
| held-out accuracy | **0.819** (317 of 387) |
| held-out macro-F1 | **0.815** |
| always-say-neutral baseline | 0.413 |
| float model before int8 | 0.819 (quantisation cost nothing measurable) |
| hard negatives in the held-out part | 0.729 (48 phrases) |
| per language | EN 0.844 · FR 0.825 · DE 0.838 · NL 0.784 |
| training accuracy | 1.000 (it memorises; held-out is the number that counts) |

Per class (held-out F1): urgency 0.845, scarcity 0.813, confirmshaming 0.814, coercion 0.833, neutral 0.825, reassurance_claim 0.760. Its recall is the weakest at 0.638: broad claims without an asterisk ("Des prix simples et honnêtes") often pass as neutral.

**Challenge set.** After the final model was trained, we wrote 72 more phrases (`model/challenge-src.txt`, 12 per class, all four languages) and scored them once. Nothing was tuned on them: **accuracy 0.778, macro-F1 0.786**. Here the weak spot is the other direction. Neutral precision is 0.45, so the model flags some plain text ("Zur Startseite", "Your appointment is tomorrow at 10:30") as pressure. Treat a tiny-brain hit as a hint to look, never as a verdict.

### What we did that could flatter the numbers

We say this plainly so nobody has to dig it up:
- The corpus grew in four rounds. Round 2 was written after reading the errors of a first training run. Round 3 (ordinary page prose and fine print) and round 4 (bare prices and numbers) were added after scanning a few pages showed that plain prose and lone numbers were flagged. Each round was trained and measured again with the same split rule. Error analysis between rounds is normal practice, but it means the held-out set is no longer fully untouched. The challenge set is: it was written after the last round and is scored once.
- Many phrases exist in several languages as close translations. Character n-grams share cognates, so a phrase's translation in the training part makes it easier in the held-out part. The per-language numbers are therefore not "zero-shot" numbers.
- The corpus is ours: one team's idea of how these tricks are worded. Real pages are messier. We have no large, independent test set of real Belgian UI text yet, and we do not claim one.

## Use it

```js
Veto.tiny.score('Nog maar 2 op voorraad')
// -> { label: 'scarcity', p: 0.9816, probs: { urgency: 0.015, scarcity: 0.9816, … } }

Veto.tiny.explain('Hurry, only 2 left!', 4)
// -> same, plus because: [{ feature: 'left', kind: 'word', weight: 0.471 }, { feature: 'only 0', kind: 'bigram', … }, …]
//    the features that pushed hardest toward the winning label (digits show as 0)

Veto.tiny.scan(pageText, { min: 0.6, minWords: 2 })
// -> [{ text, label, p }] for sentences that are not neutral; each text is a verbatim slice of the input.
//    Pieces with fewer than 2 words are skipped: a lone "1,800" or "Free" is a label, not a claim.

Veto.tiny.info
// -> { params, bytes, trainedOn, nTrain, nTest, heldOutAccuracy, macroF1, labels, langs, dims, date }
```

`p` is the softmax output of a small linear model. It is not a calibrated probability; use it to rank, and keep thresholds conservative (we use 0.6 in `scan`).

Text longer than 600 characters is cut before scoring. The model reads phrases, not pages; use `scan()` for pages.

## Retrain

```sh
node model/build-corpus.mjs              # corpus-src/*.txt -> corpus.jsonl (reports duplicates)
node model/train.mjs --date=2026-12-10   # -> core/veto-tiny-weights.js + model/metrics.json
node --test test/tiny.test.mjs           # loads, speed, determinism, held-out = metrics.json, leakage
node model/train.mjs --sweep             # optional: compare settings by cross-validation, writes nothing
```

Training is deterministic: the same corpus and date give byte-identical weights and metrics. It takes under a minute on a laptop and peaks at about 80 MB of RAM.

## Limits

- **Phrases, not context.** It cannot see that "Only 2 left" sits next to a real, dated stock count, or that "Offer ends in 09:59" resets on reload. The rule engine and the sensor handle context (prominence, layers, pre-ticked boxes, price maths, fine-print gaps).
- **Four languages.** NL, FR and EN are the target. DE is a bonus with fewer examples. Other scripts are tokenised but the model has never seen them, so expect mostly `neutral`.
- **Small corpus.** About 1,900 phrases written by us. It knows the patterns we wrote down. New wording, slang, teen chat language and very long sentences are where it fails first.
- **It does not judge truth.** `reassurance_claim` flags "cancel anytime*"; only the fine print can say whether it is false.
- **No personal data.** It never sees who you are. It scores strings in memory and keeps nothing.

## The v2 experiment: teacher → student, not shipped (2026-12-11)

We tried the distillation idea from the roadmap below, and the shipped model is still v1. Plan and rules: `docs/plans/tiny-v2.md`. Everything needed to rerun it is here:
- `teacher/`: phrases written by a large model following `teacher/BRIEF.md`.
- `clean-teacher.mjs`
- `train2.mjs`
- `v2/`: the candidate and its metrics.

**Data**
- 14 agents of a large language model wrote about 21,000 labelled phrases in EN/NL/FR/DE, in the contexts of shops, apps and games, subscriptions, and messages.
- After cleaning, 20,537 were kept. Cleaning removed brands, duplicates, near-copies of any test phrase, and 3+-word overlaps with our demo scenes.
- Two files of templated lines were set aside by hand (`teacher/rejected/`).

**Model**
- The same hashed features as v1, with one hidden layer of 24 units.
- 393k parameters, 527 KB, about 14 µs per phrase.
- Chosen by 5-fold cross-validation on our own handwritten training phrases only.
- A neutral bias of 2.5, chosen by a rule fixed in advance on a dev set of real wording. The bias sweep printed held-out and challenge scores next to the dev score; the rule used only the dev score, but those numbers were visible while choosing, so we cannot rule out that they influenced the choice (the sweep no longer prints them before the configuration is frozen).

**Two real-wording sets**, labelled by hand before any v2 model was scored on them:
- `real-src.txt`: 133 phrases quoted in our Belgian audit (107 after removing lines already in the corpus). It was looked at during development, so it is the dev set.
- `real2-src.txt`: 89 lines, 88 scored. These are audit sentences we had not used, plus text from three Belgian company home pages. It was the test set for the v2 and v3 ship decisions (each candidate scored on it once). Having decided two releases (v2 and v3 were both judged on it, and v3 was trained with real lines that overlap it), it is a development set now, not a clean test set. Rule from 15 Dec 2026: the next candidate is judged only on newly sampled real lines, drawn independently of every existing set (other sites, collected after the candidate's configuration is frozen) and scored once; `train2.mjs --bias-sweep` no longer prints held-out or challenge scores while a configuration is being chosen (`--after-freeze` adds them).

| | v1 (shipped) | v2 candidate |
|---|---|---|
| held-out macro-F1 (387, our phrases) | 0.815 | 0.843 |
| challenge macro-F1 (72, our phrases) | 0.786 | 0.945 |
| real dev: accuracy / false alarms / pressure caught | 0.766 / 14 of 83 / 13 of 24 | 0.804 / 10 of 83 / 14 of 24 |
| **real test: macro-F1** | **0.626** | **0.616** |
| real test: accuracy | 0.739 | 0.773 |
| real test: false alarms on honest text | 20 of 71 | 15 of 71 |
| real test: pressure caught | 16 of 17 | 13 of 17 |

**Why it was not shipped.** The rule, written before the final score, was to ship only if v2 matched v1's macro-F1 on the real test with no more false alarms. v2 has fewer false alarms but misses more real pressure, and its macro-F1 is just below v1's.

**What we learned.**
- Generated phrases make the model much better at phrases like the ones we write. The challenge score went from 0.79 to 0.95.
- They do not carry over to real pages. Real pages are mostly long, plain fine print and price lists, and the generated data has too little of that.
- The next step is labelled text from real pages, not more generated text.
- The test sets are small: 88 lines with 17 pressure phrases. A difference of one or two phrases is within noise.

`core/veto-tiny.js` can load either model. v1's weights give exactly the same results as before.

## The v3 experiment: v2 plus real page wording, not shipped (2026-12-12)

The shipped model is still v1. The v3 candidate is `v3/veto-tiny-weights.js`, its numbers are in `v3/metrics.json` and `v3/extra.json`, and it is rebuilt with `node model/v3/train3.mjs` (`extra.mjs` adds the extra reporting).

**Data**
- v2's pool (20,537 teacher lines + 1,550 corpus-train lines) plus `v3/labelled.jsonl`: 7,848 lines from 64 Belgian/EU consumer sites. The labels were written by an AI labeller following an EU-law-anchored guide (`v3/LABEL_GUIDE.md`). 7,791 are neutral and only 57 are pressure (34 reassurance claims, 16 urgency, 5 scarcity, 1 confirmshaming, 1 coercion).
- Overlap with held-out, challenge, real-src and real2 was re-checked with clean-teacher's logic (exact tokens, word Jaccard >= 0.7) plus a shared 3-word run. 146 lines were dropped (all by the 3-word rule); 7,702 remain (`v3/real-clean.jsonl`). The three real2 company domains were never fetched.
- Class imbalance: all pressure lines and all 206 hard neutrals are kept; plain neutral lines are capped at 2,000 (seeded hash order); sqrt class balance as before. Used in training: 2,237 real lines.

**Choices** (`v3/sweep.json`; never real-src, real2, held-out or challenge)
- Only the real-line weight and the neutral cap were varied (mlp24, l2 1e-6, as v2). Score = mean of 5-fold CV macro-F1 on the corpus-train split and a 5-fold CV on the real lines grouped by domain (pressure-vs-neutral F1). Chosen: real weight 4, neutral cap 2,000 (score 0.451; range 0.439 to 0.451, so the choice is weak).
- The domain-grouped CV is poor for every setting: pressure-vs-neutral F1 is 0.04 to 0.06, because 57 positives from 23 domains do not generalise across domains. Real weight cut false alarms on the real lines from 1,955/7,645 (no real data) to 756/7,645.
- Neutral bias b by the v2 rule: b = 1.5 (dev macro-F1 0.684, held-out 0.843, challenge 0.931, dev false alarms 7/83).

**Results** (same scorer for all three; real2 scored once)

| | v1 (shipped) | v2 | v3 |
|---|---|---|---|
| held-out macro-F1 | 0.815 | 0.843 | 0.843 |
| challenge macro-F1 | 0.786 | 0.945 | 0.931 |
| dev (real-src) macro-F1 | 0.626 | 0.590 | 0.684 |
| dev false alarms / pressure caught | 14/83 / 13/24 | 10/83 / 14/24 | 7/83 / 15/24 |
| **real2 macro-F1** | **0.626** | 0.616 | **0.704** |
| **real2 false alarms** | **20/71** | 15/71 | **8/71** |
| **real2 pressure caught** | **16/17** | 13/17 | **13/17** |
| size / speed | 132 KB / 22 µs | 527 KB / 29 µs | 528 KB / 16 µs |

Speeds vary between runs.

**Ship decision: not shipped.** The rule was fixed before scoring: real2 macro-F1 >= v1's, false alarms <= v1's, pressure caught >= v1's minus 1. v3 passes the first two (0.704 vs 0.626, 8 vs 20) but catches 13/17 against v1's 16/17, and the floor is 15. `core/` is untouched.

**Honest limits and extra checks** (`v3/extra.json`)
- Real2 is tiny. 95% intervals: v3 pressure caught 13/17 [0.53, 0.90], v1 16/17 [0.73, 0.99]; v3 false alarms 8/71 [0.06, 0.21], v1 20/71 [0.19, 0.40]; macro-F1 bootstrap (2,000 resamples) v3 [0.51, 0.88], v1 [0.47, 0.82], v2 [0.45, 0.80]. The false-alarm gap is real; the pressure-caught gap and the macro-F1 gap are within noise.
- Production operating point (`tinyPass`: label urgency/scarcity/confirmshaming with p >= 0.9; the element-shape prefilter is ignored here, so this is not the full deployed pipeline: the shipped engine only asks the model about some elements). Real2 has 8 such pressure lines. With b: v1 flags 3/8 with 1/71 false alarms, v2 5/8 with 2/71, v3 4/8 with 1/71. On raw probabilities (b = 0): v1 3/8 and 1, v2 5/8 and 5, v3 5/8 and 3. Dev (14 such lines): v1 6 with 1/83, v2 7 with 3/83, v3 8 with 2/83.
- Leaks: 37 of the 88 real2 lines share a run of 3 consecutive words with a line in some model's training data (corpus-train, teacher or v3 real lines); none is an exact or Jaccard >= 0.7 copy. On the other 51 lines: v1 F1 0.635, 7/8 caught, 9/43 false alarms; v2 0.698, 5/8, 6/43; v3 0.774, 5/8, 3/43. The ranking does not change, but 8 pressure lines are too few to say anything about recall.
- Real2 per language (pressure caught / false alarms on neutral): nl 3 lines: v1 3, v3 2 / 37 neutral: v1 9, v3 2; fr 4 lines: v1 3, v3 2 / 11 neutral: v1 3, v3 1; en 10 lines: v1 10, v3 9 / 21 neutral: v1 7, v3 5; de: 2 neutral lines, 1 and 0 false alarms.
- The 57 real positives come from an AI labeller, not a human audit, and are mostly reassurance claims. Held-out confirmshaming F1 fell (0.81 to 0.76) and the model remains weak on rare pressure types in real wording.
- Next step: more real pressure lines (hundreds, from more domains, human-checked), not more neutral lines.

## Roadmap (not built)

Today's model is trained only on our own corpus. The plan is **distillation**: a large teacher model, run offline by us and never in the user's browser, labels many thousands of public page phrases. Then the same tiny student learns from those labels and stays this size and this fast on the phone. We would measure the student on a held-out set of real pages that we label by hand. Until that exists, the numbers above are the only ones we claim.

### Label check: one person and two AI models (2026-12-12)
197 lines from `v3/labelled.jsonl` (all 57 the AI labeller called pressure, 50 hard neutrals, 40 keyword hits, 80 random neutrals), shuffled. Labelled blind by Gemini (another company's model, same guide) and by one team member (blind, with the text before and after each line on its page and any footnote). Files: `v3/human-audit-samim.csv`, `v3/xcheck-gemini.json`, `v3/agreement.json`.

| Pair | Same label, 6 types | Cohen's kappa | kappa, 3 types the site uses |
|---|---|---|---|
| Person vs Haiku (our labeller) | 134 of 197 | 0.42 | 0.43 |
| Person vs Gemini | 117 of 197 | 0.14 | 0.27 |
| Haiku vs Gemini | 154 of 197 | 0.37 | 0.42 |

- Lines called pressure: person 86, Haiku 57, Gemini 18. All three agree on 106 of 197.
- The person labelled 42 of these lines twice (once choosing between the two AI readings, once blind): the same label 29 times (69%).
- Reading: agreement is moderate at best, and even one person is not consistent with themselves on a third of the lines. Most real page text is not a dark pattern, and the line between a soothing promise and plain information is subjective. This is why Veto's verdict comes from rules that check context, and the tiny model only adds hints, and only for urgency, scarcity and confirmshaming at p >= 0.9. The labeller said the many off-topic lines (headlines, product names) made the task hard; one rater is a small check, not a gold standard.
