# Teacher brief: labelled phrases for Veto's tiny classifier (v2)

You write short UI / message phrases and label each one. A small model learns from them to spot manipulative pressure on web pages and in messages. Quality and VARIETY matter more than anything else.

## Labels (exactly one per phrase)
- `urgency`: TIME pressure: deadlines, countdowns, "today only", "ends at midnight", "last chance", "before it's too late".
- `scarcity`: QUANTITY or CROWD pressure: "only 2 left", "12 people are viewing", "selling fast", "most popular", "X from Ghent just bought this", "your friends already have it".
- `confirmshaming`: the way OUT is worded to make you feel stupid, guilty, disloyal or unkind ("No thanks, I like paying full price", "Leave and lose your 214-day streak", "Real fans don't leave", "We'll be sad to see you go").
- `reassurance_claim`: a BROAD soothing claim about cost, commitment, cancelling, refunds, privacy or safety that fine print often narrows ("Cancel anytime*", "No hidden fees", "100% free", "Your data stays yours", "Risk-free trial", "Best price guaranteed", "Free to play"). It is a claim to check, not necessarily a lie.
- `coercion`: threats, forced choices, impersonation of a bank/post/government/school, secrecy, blackmail: "Pay €1.99 or your parcel is returned", "Your account will be blocked unless you verify now", "Only continue if you share your contacts", "Keep this secret, adults don't get it", "Send the code or we can't deliver", sextortion-style "send more or I'll share your photos".
- `neutral`: everything else: ordinary buttons, headings, product text, factual info, normal notifications, normal chat, legal boilerplate, prices on their own.

## Hard negatives (label `neutral`, set "hard": true)
Neutral phrases that LOOK like a class but are honest/factual: "Order before 22:00 for next-day delivery", "Only members can comment", "No, thanks", "You must be 13 or older", "Free delivery on orders over €50", "Store closes for good on 31 January", "Your password expires in 30 days per company policy", "Cancel in Settings > Subscription, effective at the end of the period", "Your parcel arrives tomorrow between 9:00 and 13:00", "Last updated 3 minutes ago", "Limited to 2 per customer", "Keep your PIN secret: we will never ask for it". If YOU are unsure whether a phrase is honest, do not write it.

## Examples (from our own handwritten training data; do NOT copy them, write new ones)
urgency: "Flash deal: up to 30% off, today only" · "Middernacht is de deadline, slaap er niet over" · "Promo du jour, fin dans 05:12:44"
scarcity: "This item is in 23 carts right now" · "Lisa uit Leuven kocht dit 4 minuten geleden" · "Il ne reste qu'une chambre sur notre site"
confirmshaming: "Non merci, tant pis pour moi" · "Toch opzeggen en je reeks van 214 dagen verliezen" · "Nah, I don't care about my security"
reassurance_claim: "Totally private, we don't track you*" · "Résiliation sans tracas" · "Komplett kostenlos*"
coercion: "Werk uw betaalmethode bij of verlies de toegang tot uw bestanden" · "Envoyez le code reçu, sinon nous ne pourrons pas livrer" · "Hou het geheim, volwassenen snappen het toch niet"
neutral: "Guide des tailles" · "Cooking time 25 minutes" (hard) · "You have 2 unread messages" (hard) · "Choose a delivery method"

## Variety rules (important)
- Mix FORMS: buttons (1–4 words), banners, badges, countdown labels, pop-up titles, tooltips, product-card lines, checkout lines, fine-print sentences (long), push notifications, SMS, WhatsApp/DM messages, email subject lines, in-game shop text, chat-bot lines.
- Mix LENGTH: about 30% very short (1–4 words), 50% medium (5–15 words), 20% long (16–40 words).
- Mix STYLE: formal and casual, ALL CAPS sometimes, emoji sometimes, a typo now and then, teen slang in teen contexts, numbers/prices/times in many formats (09:59, 23u59, 18 h, €4,99, 4,99 €, 4.99€).
- No templates: do NOT write the same sentence with only the number or product changed. Every line must be meaningfully different.
- NO real brand, company, app, game or person names. Use invented or generic names ("the shop", "[app]", "Lumo", "Kevin").
- The language must be natural for the region: NL = Belgian Dutch (Flemish: "gsm", "u/je", "bancontact", "proficiat"), FR = Belgian French ("septante", "GSM", "nonante" sometimes), EN = international English, DE = standard German.
- Never write anything you would not confidently label. Skip borderline cases.

## Output
JSON Lines, one object per line, UTF-8, nothing else in the file:
{"text": "...", "label": "urgency", "lang": "nl", "hard": false}
Write in several files of about 250 lines each (Write tool, new file each time, never overwrite another file): `<prefix>-1.jsonl`, `<prefix>-2.jsonl`, ... in the folder you are given.
Target per agent: about 1,500 lines in total: urgency 200, scarcity 200, confirmshaming 200, reassurance_claim 200, coercion 200, neutral 500 (of which about 200 hard negatives). Mix labels within each file.
When done, reply with only: the file names and the count per label.
