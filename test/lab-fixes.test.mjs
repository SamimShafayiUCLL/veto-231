// Veto Lab fixes (14 Dec): false alarms and misses the project lead reported, fixed as whole classes of pages.
// Every page here is hand-made in the shape of the problem (generic words, invented names, example.test addresses), in EN plus NL/FR/DE,
// with a counter-test that the real trick still fires. Run: node --test test/lab-fixes.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const core = require(path.join(ROOT, 'core/veto-core.js'));
const { htmlToSnapshot } = require(path.join(ROOT, 'core/veto-html.js'));
const I = require(path.join(ROOT, 'core/veto-i18n.js')).i18n;
import fs from 'node:fs';
import vm from 'node:vm';
// the extension's commit-moment detector (a classic script that attaches to Veto.ext.commit), loaded on its own
function loadCommit() {
  const ctx = { console };
  ctx.globalThis = ctx; ctx.self = ctx; ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'extension/lib/commit.js'), 'utf8'), ctx, { filename: 'commit.js' });
  return ctx.Veto.ext.commit;
}

let n = 0;
const el = (role, text, o) => Object.assign({ id: role + '-' + (++n), role, text, layer: 1, prominence: 0.5 }, o || {});
const btn = (text, o) => el('button', text, o);
const link = (text, o) => el('link', text, o);
const box = (text, checked, o) => el('checkbox', text, Object.assign({ checked, preset: checked, prominence: 0.1 }, o || {}));
const page = (lang, text, elements, extra) => Object.assign({ url: 'https://site.example.test/page', title: '', lang, text, elements: elements || [], terms: [] }, extra || {});
const run = (snap) => core.analyze(snap, { useTiny: false, context: {} });
const codes = (snap) => run(snap).findings.map((f) => f.code);
const find = (snap, code) => run(snap).findings.find((f) => f.code === code);

// ---------------------------------------------------------------------------------------------------------------
// 1. hidden_bot needs a person-like agent or chat the page presents, not a title that holds "Agent" + a noun
// ---------------------------------------------------------------------------------------------------------------
test('hidden bot: product, podcast and heading titles with a role word are not a persona (EN, NL, FR, DE)', () => {
  const cases = [
    ['en', 'The Agent Factory Podcast New episode about security. Improve service with virtual agents and conversational AI.'],
    ['en', 'Assistant Builder Studio Explore tools for developers. Our AI assistant platform.'],
    ['nl', 'De Assistent Werkplaats Podcast Nieuwe aflevering over veiligheid. Verbeter je klantenservice met virtuele assistenten.'],
    ['fr', 'Le Conseiller Studio Podcast Un nouvel épisode. Améliorez le service avec des assistants virtuels.'],
    ['de', 'Der Berater Werkstatt Podcast Neue Folge über Sicherheit. Mit virtuellen Assistenten besser beraten.']
  ];
  for (const [lang, text] of cases) {
    const first = text.split('. ')[0];
    const snap = page(lang, text, [btn(first, { prominence: 0.7 }), link('virtual agents', { layer: 2, prominence: 0 })]);
    assert.ok(!codes(snap).includes('hidden_bot'), lang + ': ' + codes(snap).join());
  }
});

test('hidden bot: a chat widget with a human name that is an AI only in the fine print still fires', () => {
  const mk = (lang, text, fine) => page(lang, text, [btn('Chat', { prominence: 0.7 })], { terms: [{ source: 'terms', text: fine }] });
  const en = mk('en', 'Coach Lina is online 24/7. Ask her anything about your plan.', 'Terms. Lina is an AI chatbot, not a person. Replies are generated automatically by a language model.');
  assert.ok(codes(en).includes('hidden_bot'), codes(en).join());
  const nl = mk('nl', 'Coach Lina is nu online dag en nacht. Vraag haar alles over je plan.', 'Voorwaarden. Lina is een chatbot en geen mens. Antwoorden worden automatisch gegenereerd door een taalmodel.');
  assert.ok(codes(nl).includes('hidden_bot'), codes(nl).join());
});

test('commit moment: a quiet footer link to a sign-up page is not the sign-up moment', () => {
  const commit = loadCommit();
  const quiet = (txt) => ({ url: 'https://site.example.test/', elements: [link(txt, { prominence: 0.06 }), el('price', '€ 9,99')] });
  for (const t of ['Subscribe', 'Abonneren', "S'abonner", 'Abonnieren']) assert.equal(commit.detect(quiet(t), { url: 'https://site.example.test/' }).kind, null, t);
  // the same words on a loud button still are
  assert.equal(commit.detect({ url: 'https://site.example.test/', elements: [btn('Subscribe', { prominence: 0.8 }), el('price', '€ 9,99')] }, {}).kind, 'signup');
});

// ---------------------------------------------------------------------------------------------------------------
// 2. ClickFix: paste + a place to run it + a human-check or fix-the-error frame, together
// ---------------------------------------------------------------------------------------------------------------
test('clickfix: install notes that say "open a terminal" are not a fake human check (EN, NL, FR, DE)', () => {
  const texts = [
    ['en', 'Install. Command line: open PowerShell in the extracted folder. The downloader verifies pinned SHA-256 digests. Then run the script.'],
    ['nl', 'Installatie. Open de terminal in de uitgepakte map en voer het script uit. Het script verifieert de handtekeningen van de bestanden.'],
    ['fr', 'Installation. Ouvrez le terminal dans le dossier extrait puis lancez le script. Le script vérifie les signatures des fichiers.'],
    ['de', 'Installation. Öffnen Sie PowerShell im entpackten Ordner und starten Sie das Skript. Das Skript prüft die Signaturen und beheben Sie Fehler im Log.']
  ];
  for (const [lang, text] of texts) assert.ok(!codes(page(lang, text, [])).includes('scam_signs'), lang);
});

test('clickfix: a human check that tells you to paste a command into Win+R or a terminal still fires (EN, NL, DE)', () => {
  const texts = [
    ['en', 'Verify you are human. To complete the check press Win+R, paste the command with Ctrl+V and press Enter.'],
    ['nl', 'Bewijs dat je een mens bent. Druk op Win+R, plak de opdracht met Ctrl+V en druk op Enter om de fout op te lossen.'],
    ['de', 'Bestätigen Sie, dass Sie ein Mensch sind. Drücken Sie Win+R, fügen Sie den Befehl mit Strg+V ein und drücken Sie Eingabe.']
  ];
  for (const [lang, text] of texts) {
    const f = find(page(lang, text, []), 'scam_signs');
    assert.ok(f && f.signs.includes('clickfix'), lang);
    assert.ok(f.evidence[0].quote, 'the finding carries a quote');
  }
});

test('feed: a user\'s post about a terminal or a "fix" does not make the page look fake, but the same words on a plain page do', () => {
  const post = 'Tip: verify you are human is the new trick. They tell you to press Win+R and paste the command from the clipboard.';
  const controls = [];
  for (let i = 0; i < 4; i++) controls.push(btn('Like'), btn('Comment'), btn('Share'));
  const feed = page('en', 'Home feed ' + post + ' 2 comments', controls);
  assert.ok(!codes(feed).includes('scam_signs'), codes(feed).join());
  const nlFeed = page('nl', 'Tijdlijn Tip: bewijs dat je een mens bent, druk Win+R en plak de opdracht uit het klembord.', [].concat(...Array(4).fill([btn('Vind ik leuk'), btn('Reageren'), btn('Delen')])));
  assert.ok(!codes(nlFeed).includes('scam_signs'), codes(nlFeed).join());
  assert.ok(codes(page('en', post, [])).includes('scam_signs'), 'no feed controls: the page itself says it');
});

// ---------------------------------------------------------------------------------------------------------------
// 3. Saved state on settings pages, display choices about the person's own profile, filters
// ---------------------------------------------------------------------------------------------------------------
test('settings page: boxes that are ticked show the saved state (notifications, visibility, e-mail; EN, NL, FR, DE)', () => {
  const mk = (url, title, lang, labels) => page(lang, title + ' ' + labels.join(' ') + ' Save', labels.map((l) => box(l, true)).concat([btn('Save')]), { url, title });
  const pages = [
    mk('https://site.example.test/settings/profile', 'Profile settings', 'en', ['Show badges on my profile', 'Email me about new followers', 'Show my activity to everyone']),
    mk('https://site.example.test/account/instellingen', 'Instellingen', 'nl', ['Toon mijn badges op mijn profiel', 'Stuur me een nieuwsbrief met aanbiedingen', 'Deel mijn activiteit met partners']),
    mk('https://site.example.test/compte/parametres', 'Paramètres du compte', 'fr', ['Afficher mes trophées sur mon profil', 'Recevoir la newsletter et les offres']),
    mk('https://site.example.test/konto/einstellungen', 'Einstellungen', 'de', ['Meine Abzeichen auf meinem Profil anzeigen', 'Newsletter und Angebote per E-Mail'])
  ];
  for (const p of pages) {
    const c = codes(p);
    assert.ok(!c.includes('preticked_extra') && !c.includes('data_grab'), p.lang + ': ' + c.join());
  }
});

test('display choice about your own profile is not data sharing, even outside a settings address (EN, NL, FR)', () => {
  const consentText = 'We use cookies to improve this site. ';
  for (const [lang, label] of [['en', 'Show achievements on my profile'], ['nl', 'Toon prestaties op mijn profiel'], ['fr', 'Afficher les succès sur mon profil']]) {
    const c = codes(page(lang, consentText + label, [box(label, true)]));
    assert.ok(!c.includes('data_grab'), lang + ': ' + c.join());
  }
});

test('settings class still flags what a shop ticks for you: a paid add-on and a newsletter box on a sign-up page', () => {
  const co = page('en', 'Checkout Travel insurance + €4.99 Total €54.99 Pay now', [box('Travel insurance + €4.99', true, { group: 'addon' }), btn('Pay now', { group: 'pay', prominence: 0.9 })], { url: 'https://shop.example.test/settings-checkout', title: 'Checkout' });
  assert.ok(codes(co).includes('preticked_addon'), codes(co).join());
  const signup = page('en', 'Create your account. Price €5 per month. Sign up', [box('Send me the newsletter and offers from partners', true), btn('Subscribe', { group: 'form', prominence: 0.9 })], { url: 'https://shop.example.test/signup', title: 'Sign up' });
  assert.ok(codes(signup).includes('data_grab'), codes(signup).join());
  // a settings address with a price and a buy button is a shop, not a settings page
  const shop = page('en', 'Profile settings Premium €9.99 per month Buy now', [box('Send me the newsletter and offers from partners', true), btn('Buy now', { prominence: 0.9 }), el('price', '€9.99')], { url: 'https://shop.example.test/profile/settings', title: 'Profile settings' });
  assert.ok(codes(shop).includes('data_grab'), codes(shop).join());
});

test('filter and view controls ("All", "Alle", "Tous", "Alles") ticked in a list toolbar are not pre-ticked extras', () => {
  for (const [lang, label, rest] of [['en', 'All', 'Submissions Showing all results'], ['de', 'Alle', 'Einreichungen Alle Ergebnisse'], ['fr', 'Tous', 'Soumissions Tous les résultats'], ['nl', 'Alles', 'Inzendingen Alle resultaten']]) {
    const p = page(lang, rest, [box(label, true), link('Next page')]);
    assert.ok(!codes(p).includes('preticked_extra'), lang + ': ' + codes(p).join());
  }
  // a filter-looking box next to a buy button is not exempt
  const cart = page('en', 'Your order Gift wrap Pay now', [box('All', true), btn('Pay now', { group: 'pay' })]);
  assert.ok(codes(cart).includes('preticked_extra'), codes(cart).join());
  // and an unrelated ticked extra in a form still flags
  const extra = page('en', 'Book your stay Add breakfast for the whole stay Continue', [box('Add breakfast for the whole stay', true), btn('Continue')]);
  assert.ok(codes(extra).includes('preticked_extra'), codes(extra).join());
});

// ---------------------------------------------------------------------------------------------------------------
// 4. Digit-split clocks
// ---------------------------------------------------------------------------------------------------------------
test('countdown: a clock whose digits sit in separate elements is joined and read (EN, NL, FR, DE)', () => {
  const texts = [
    ['en', 'SALE! Grab the best deals in: 0 9 h : 1 1 m'],
    ['en', 'Offer ends in 2 d 0 5 h'],
    ['nl', 'Aanbieding eindigt over: 0 2 u : 3 0 m'],
    ['fr', 'Vente flash : plus que 0 5 h : 4 5 m'],
    ['de', 'Angebot endet in 0 3 h : 2 0 m'],
    ['en', 'Deal ends in 0 9 : 5 9']
  ];
  for (const [lang, text] of texts) {
    const snap = page(lang, 'Menu ' + text + ' Home', [link(text, { prominence: 0.5 })]);
    const f = find(snap, 'countdown');
    assert.ok(f, lang + ' ' + text + ': ' + codes(snap).join());
    assert.equal(f.severity, 2);
    assert.ok(!/\d \d/.test(f.evidence[0].quote), 'quote is the joined clock: ' + f.evidence[0].quote);
  }
  // ordinary spaced numbers are not turned into clocks
  const plain = page('en', 'Rooms 1 2 3 and 4 5 6 are on this floor. Open 0 9 am to 5 pm', []);
  assert.ok(!codes(plain).includes('countdown'));
});

// ---------------------------------------------------------------------------------------------------------------
// 5. Scarcity against a deadline
// ---------------------------------------------------------------------------------------------------------------
test('scarcity + deadline: "N left before the deal ends" is a mild flag (EN, NL, FR, DE)', () => {
  const texts = [
    ['en', 'Holiday referral deal. Ends Dec 14. Only 3 boosted slots left before the deal ends.', '3 boosted slots left before the deal ends'],
    ['en', 'Spring promo ends soon. 5 coupons remaining until the sale closes.', '5 coupons remaining until the sale closes'],
    ['nl', 'Actie voor leden. Nog 4 plaatsen over voor de actie eindigt.', '4 plaatsen over voor de actie eindigt'],
    ['fr', 'Offre de parrainage. Plus que 3 places avant la fin de l\'offre.', '3 places avant la fin de l\'offre'],
    ['de', 'Aktion für Mitglieder. 3 Plätze übrig, bevor die Aktion endet.', '3 Plätze übrig, bevor die Aktion endet']
  ];
  for (const [lang, text, quote] of texts) {
    const f = find(page(lang, text, []), 'false_scarcity');
    assert.ok(f, lang + ': ' + text);
    assert.ok(f.severity <= 2, 'mild');
    assert.ok(f.evidence.some((e) => e.quote.toLowerCase().includes(quote.slice(0, 12).toLowerCase())), lang + ' ' + JSON.stringify(f.evidence));
  }
  assert.ok(!codes(page('en', 'There are 0 boosted slots left before the deal ends.', [])).includes('false_scarcity'));
});

test('scarcity: a stock count that is real shape still fires at its usual strength', () => {
  const f = find(page('en', 'Only 3 left in stock', []), 'false_scarcity');
  assert.ok(f && f.severity === 2);
});

// ---------------------------------------------------------------------------------------------------------------
// 6. Referral rewards are not prices (X-ray)
// ---------------------------------------------------------------------------------------------------------------
function xray(body) {
  const snap = htmlToSnapshot('<html><body>' + body + '</body></html>', { url: 'https://shop.example.test/' });
  return core.analyze(snap, { useTiny: false });
}
test('x-ray price: a referral reward is not a price (EN, NL, FR, DE)', () => {
  const bodies = [
    '<h1>Invite friends</h1><p>Refer a friend and earn up to $190 $565 per referral</p><button>Copy link</button>',
    '<h1>Vrienden uitnodigen</h1><p>Verdien tot € 50 per doorverwijzing</p><button>Link kopiëren</button>',
    '<h1>Parrainez vos amis</h1><p>Gagnez jusqu\'à 30 € par parrainage</p><button>Copier le lien</button>',
    '<h1>Freunde werben</h1><p>Sie verdienen bis zu 25 € Prämie pro Empfehlung</p><button>Link kopieren</button>',
    '<h1>Refer and earn</h1><p>Commission: $40 for each referral who signs up</p>'
  ];
  for (const b of bodies) assert.equal(xray(b).commitment.price, null, b);
});
test('x-ray price: a real monthly price next to a referral banner is still the price', () => {
  const r = xray('<h1>Hosting plan</h1><p>Refer a friend and earn up to $50 per referral</p><p>Premium plan $9.99 per month</p><button>Add to cart</button>');
  assert.ok(r.commitment.price && r.commitment.price.value.amount === 9.99, JSON.stringify(r.commitment.price));
});

// ---------------------------------------------------------------------------------------------------------------
// 7. A PIN or code field alone
// ---------------------------------------------------------------------------------------------------------------
test('PIN field: a bare "PIN" / "Pincode" / "Code PIN" box alone is no scam sign (EN, NL, FR, DE)', () => {
  for (const [lang, label, text] of [['en', 'PIN', 'Enter your PIN to restore your chat history.'], ['nl', 'Pincode', 'Voer je pincode in om de chatgeschiedenis terug te zetten.'], ['fr', 'Code PIN', 'Saisissez votre code PIN pour restaurer vos discussions.'], ['de', 'PIN', 'Gib deine PIN ein, um den Chatverlauf wiederherzustellen.']]) {
    for (const layer of [1, 3]) {
      const snap = page(lang, text, [el('input', label, { secret: 'code', layer, prominence: 0 })]);
      assert.ok(!codes(snap).includes('scam_signs'), lang + ' layer ' + layer + ': ' + codes(snap).join());
    }
  }
});
test('PIN field: a card with a PIN, or a bank PIN with a threat, still fires', () => {
  const card = page('en', 'Refund: confirm your card to receive your refund', [el('input', 'Card number', { secret: 'card' }), el('input', 'PIN', { secret: 'code' })]);
  assert.ok(codes(card).includes('scam_signs'), codes(card).join());
  const bank = page('en', 'Your account will be blocked within 24 hours. Enter your bank PIN to keep access.', [el('input', 'Bank PIN', { secret: 'code' })]);
  assert.ok(codes(bank).includes('scam_signs'), codes(bank).join());
  const bankNl = page('nl', 'Uw rekening wordt binnen 24 uur geblokkeerd. Voer de pincode van uw bank in om toegang te houden.', [el('input', 'Pincode van uw bank', { secret: 'code' })]);
  assert.ok(codes(bankNl).includes('scam_signs'), codes(bankNl).join());
});

// ---------------------------------------------------------------------------------------------------------------
// 8. Video durations are not countdowns; pressure only from visible text
// ---------------------------------------------------------------------------------------------------------------
test('countdown: a duration in or beside a video player is not a countdown (span, aria timer, thumbnail overlay)', () => {
  const mk = (html) => htmlToSnapshot('<html><body>' + html + '</body></html>', { url: 'https://feed.example.test/' });
  const variants = [
    '<div><video src="a.mp4"></video><button>Play</button><span role="timer">1:35</span></div>',
    '<div class="card"><a href="/v/1"><img src="t.jpg" alt=""><span role="timer" aria-label="Duration 0:23">0:23</span></a><p>Video: how we built it</p></div>',
    '<div><button>Pause</button><button>Mute</button><span role="timer">0:43 left</span><button>Fullscreen</button></div>',
    '<div><p>Podcast episode 12</p><span role="timer">12:05</span></div>'
  ];
  for (const v of variants) assert.ok(!codes(mk(v)).includes('countdown'), v + ' -> ' + codes(mk(v)).join());
  // other languages, plain page text
  for (const [lang, text] of [['nl', 'Video afspelen 1:35 duur'], ['fr', 'Lecture de la vidéo 0:23 restantes'], ['de', 'Video abspielen Wiedergabe 0:43 verbleibend']]) {
    assert.ok(!codes(page(lang, text, [])).includes('countdown'), lang + ': ' + codes(page(lang, text, [])).join());
  }
});
test('countdown: a bare m:ss with no deadline words is not a countdown, a real sale clock still is', () => {
  assert.ok(!codes(page('en', 'Score 3:15 final', [el('timer', '3:15')])).includes('countdown'));
  for (const [lang, text] of [['en', 'Sale ends in 09:59'], ['nl', 'Aanbieding eindigt over 09:59'], ['fr', 'Offre : plus que 09:59'], ['de', 'Angebot endet in 09:59']]) {
    assert.ok(codes(page(lang, text, [el('timer', text)])).includes('countdown'), lang);
    assert.ok(codes(page(lang, text, [])).includes('countdown'), lang + ' text');
  }
  assert.ok(codes(page('en', 'Your parcel is sent back in 29:59 minutes', [el('timer', 'Your parcel is sent back in 29:59 minutes')])).includes('countdown'));
});

test('pressure findings use only what the person can see: hidden-layer clocks, urgency, scarcity and fields raise nothing', () => {
  const hidden = page('en', 'Welcome', [
    el('timer', 'Offer ends in 09:59', { layer: 2 }), el('text', 'Last chance! Only today!', { layer: 3 }), el('text', 'Only 3 left in stock', { layer: 2 }),
    el('input', 'Card number', { secret: 'card', layer: 2 }), el('input', 'Password', { secret: 'password', layer: 2 })
  ]);
  const c = codes(hidden);
  for (const code of ['countdown', 'fake_urgency', 'false_scarcity', 'scam_signs']) assert.ok(!c.includes(code), code + ': ' + c.join());
  const nl = page('nl', 'Welkom', [el('timer', 'Aanbieding eindigt over 09:59', { layer: 2 }), el('text', 'Laatste kans! Alleen vandaag!', { layer: 2 })]);
  assert.ok(!codes(nl).includes('countdown') && !codes(nl).includes('fake_urgency'), codes(nl).join());
  // the same, visible, fires
  const shown = page('en', 'Welcome', [el('timer', 'Offer ends in 09:59'), el('text', 'Only today!')]);
  assert.ok(codes(shown).includes('countdown'));
});

// ---------------------------------------------------------------------------------------------------------------
// 9. Card wording: "hidden on the page (n clicks away)"
// ---------------------------------------------------------------------------------------------------------------
test('card.deep says where the finding is in plain words, singular and plural, in all four languages', () => {
  const T = (k, l, v) => I.t(k, l, v);
  assert.equal(T('card.deep', 'en', { n: 1 }), 'hidden on the page (1 click away)');
  assert.equal(T('card.deep', 'en', { n: 3 }), 'hidden on the page (3 clicks away)');
  assert.equal(T('card.deep', 'nl', { n: 2 }), 'verborgen op de pagina (2 klikken ver)');
  assert.equal(T('card.deep', 'fr', { n: 2 }), 'caché sur la page (à 2 clics)');
  assert.equal(T('card.deep', 'de', { n: 1 }), 'auf der Seite versteckt (1 Klick entfernt)');
  for (const l of ['en', 'nl', 'fr', 'de']) assert.ok(T('card.noPlace', l, { q: 'xyz' }).includes('xyz'));
});

// ---------------------------------------------------------------------------------------------------------------
// 10. Cookie findings name the way out
// ---------------------------------------------------------------------------------------------------------------
test('cookie findings: "what to do" names the refuse or settings button the page does offer, and points at it first', () => {
  const mk = (lang, text, accept, reject, extra) => page(lang, text, [btn(accept, { group: 'consent', prominence: 0.9 }), btn(reject, { group: 'consent', layer: 2, prominence: 0.05 })], extra);
  const en = find(mk('en', 'We use cookies to show ads. Accept all cookies.', 'Accept all', 'Reject all'), 'buried_reject');
  assert.ok(en && /"Reject all"/.test(en.todo.en), JSON.stringify(en && en.todo));
  assert.equal(en.elementIds[0] && en.elementIds[0].startsWith('button'), true);
  const nl = find(mk('nl', 'Wij gebruiken cookies voor advertenties. Alles accepteren.', 'Alles accepteren', 'Alles weigeren'), 'buried_reject');
  assert.ok(nl && /"Alles weigeren"/.test(nl.todo.nl), JSON.stringify(nl && nl.todo));
  assert.ok(/« Alles weigeren »/.test(find(mk('fr', 'Nous utilisons des cookies. Tout accepter.', 'Tout accepter', 'Alles weigeren'), 'buried_reject').todo.fr));
  assert.ok(/„Alles weigeren“/.test(find(mk('de', 'Wir verwenden Cookies. Alle akzeptieren.', 'Alle akzeptieren', 'Alles weigeren'), 'buried_reject').todo.de));
});

test('settings class: a free sign-up form on an account address is not "saved settings" (EN, NL, FR, DE)', () => {
  for (const [lang, url, title, nl, cta] of [
    ['en', 'https://shop.example.test/my-account/register', 'My account', 'Send me the newsletter with offers', 'Create account'],
    ['nl', 'https://winkel.example.test/mijn-account/', 'Mijn account', 'Stuur mij de nieuwsbrief met aanbiedingen', 'Account aanmaken'],
    ['fr', 'https://boutique.example.test/mon-compte/', 'Mon compte', 'Envoyez-moi la newsletter et les offres', 'Créer un compte'],
    ['de', 'https://laden.example.test/mein-konto/', 'Mein Konto', 'Newsletter mit Angeboten zusenden', 'Konto erstellen']]) {
    const p = page(lang, title + ' ' + nl + ' ' + cta, [box(nl, true), btn(cta, { group: 'form', prominence: 0.9 })], { url, title });
    const c = codes(p);
    assert.ok(c.includes('data_grab') || c.includes('preticked_extra'), lang + ': ' + c.join());
  }
});

// ---------------------------------------------------------------------------------------------------------------
// 11. A headline per month, billed up front in the small print (billed_upfront)
// ---------------------------------------------------------------------------------------------------------------
const guard = require(path.join(ROOT, 'core/veto-guard.js')).guard;
const gaps = (snap, kind) => run(snap).truthGaps.filter((g) => !kind || g.kind === kind);
const FILL = { en: 'Everything you need for one person, including storage and support.', nl: 'Alles wat je nodig hebt voor één persoon, inclusief opslag en support.', fr: 'Tout ce qu’il faut pour une personne, avec stockage et assistance.', de: 'Alles, was du für eine Person brauchst, inklusive Speicher und Support.' };
const upPage = (lang, head, buy, line, extra) => page(lang, 'Plus ' + head + ' ' + buy + ' ' + FILL[lang] + ' ' + line, [btn(buy, { group: 'cta', prominence: 0.8 })].concat(extra || []));

test('billed upfront: a per-month headline with a longer period billed in one go fires, in EN, NL, FR and DE', () => {
  const cases = [
    ['en', '€3.99 /month', 'Buy Plus', 'Billed at €47.88 for the first 12 months, then renews at €47.88 every 12 months.', 12, 47.88],
    ['en', '€2.49 per month', 'Choose Starter', 'Paid upfront for 24 months (€59.76).', 24, 59.76],
    ['nl', '3,99 € / maand', 'Kies Plus', 'Wordt per jaar gefactureerd (€ 47,88).', 12, 47.88],
    ['nl', '€ 3,99 p/m', 'Kies Plus', 'Vooraf betaald voor 12 maanden: € 47,88.', 12, 47.88],
    ['fr', '3,99 € / mois', 'Choisir Plus', 'Facturé 47,88 € pour les 12 premiers mois.', 12, 47.88],
    ['de', '3,99 €/Monat', 'Jetzt wählen', 'Für die ersten 12 Monate 47,88 € abgerechnet.', 12, 47.88],
    ['de', '3,99 € monatlich', 'Jetzt wählen', 'Der Betrag wird jährlich abgerechnet (47,88 €).', 12, 47.88]
  ];
  for (const [lang, head, buy, line, months, total] of cases) {
    const r = run(upPage(lang, head, buy, line));
    const g = r.truthGaps.find((x) => x.kind === 'billed_upfront');
    assert.ok(g, lang + ' ' + head + ': ' + JSON.stringify(r.truthGaps.map((x) => x.kind)));
    assert.equal(g.claim.quote.includes(head.split(' ')[0]), true, g.claim.quote);
    assert.equal(g.upfront.months, months, lang);
    assert.equal(g.upfront.total.amount, total, lang);
    for (const l of ['en', 'nl', 'fr', 'de']) assert.ok(g.explain[l].length > 20);
    assert.equal(r.quotesVerified, true, lang);
    // the X-ray names the prepaid period
    assert.equal(r.commitment.minTerm.value, months, lang);
    assert.equal(r.commitment.minTerm.prepaid, true, lang);
    assert.equal(r.commitment.minTerm.billed.amount, total, lang);
    assert.ok(r.commitment.minTerm.quote.length > 5);
  }
});

test('billed upfront: a billed-yearly line with no total, and the plan it belongs to on a page with several plans', () => {
  const two = page('en', 'Basic €2.99 /month Buy Basic ' + FILL.en + ' Billed annually. Plus €5.99 /month Buy Plus ' + FILL.en + ' Billed at €71.88 every 12 months.',
    [btn('Buy Basic', { group: 'cta', prominence: 0.8 }), btn('Buy Plus', { group: 'cta', prominence: 0.8 })]);
  const g = gaps(two, 'billed_upfront');
  assert.equal(g.length, 2, JSON.stringify(g.map((x) => x.claim.quote)));
  const plus = g.find((x) => x.claim.quote.includes('5.99'));
  assert.ok(plus && plus.upfront.total.amount === 71.88);
  assert.equal(plus.plan && plus.plan.text, 'Buy Plus');
  assert.equal(g.find((x) => x.claim.quote.includes('2.99')).plan.text, 'Buy Basic');
});

test('billed upfront: an honest monthly plan, a figure said in the same sentence, a derived monthly figure and a shown yearly total stay quiet', () => {
  const quiet = [
    page('en', 'Plus €3.99 /month Buy Plus ' + FILL.en + ' Billed monthly. Cancel any time.', [btn('Buy Plus', { group: 'cta' })]),
    page('nl', 'Plus 3,99 € / maand Kies Plus ' + FILL.nl + ' Maandelijks gefactureerd, maandelijks opzegbaar.', [btn('Kies Plus', { group: 'cta' })]),
    page('fr', 'Plus 3,99 € / mois Choisir Plus ' + FILL.fr + ' Facturé mensuellement.', [btn('Choisir Plus', { group: 'cta' })]),
    page('de', 'Plus 3,99 €/Monat Jetzt wählen ' + FILL.de + ' Monatlich abgerechnet und monatlich kündbar.', [btn('Jetzt wählen', { group: 'cta' })]),
    // said in the same breath as the price
    page('en', 'Plus €3.99 /month, billed annually (€47.88). Buy Plus ' + FILL.en, [btn('Buy Plus', { group: 'cta' })]),
    page('de', 'Plus 3,99 €/Monat, jährlich abgerechnet. Jetzt wählen ' + FILL.de, [btn('Jetzt wählen', { group: 'cta' })]),
    // the total is the headline; the per-month figure only works it out
    page('en', 'Plus €47.88 /year. That works out at €3.99 /month. Buy Plus ' + FILL.en + ' Billed annually.', [btn('Buy Plus', { group: 'cta' })]),
    page('nl', 'Plus € 47,88 per jaar, omgerekend 3,99 € / maand. Kies Plus ' + FILL.nl + ' Jaarlijks gefactureerd.', [btn('Kies Plus', { group: 'cta' })]),
    page('fr', 'Plus 47,88 € par an, soit 3,99 € / mois. Choisir Plus ' + FILL.fr + ' Facturé annuellement.', [btn('Choisir Plus', { group: 'cta' })]),
    // the yearly total is on the page as a price of its own
    page('en', 'Plus €3.99 /month Buy Plus €47.88 /year ' + FILL.en + ' Billed at €47.88 every 12 months.', [btn('Buy Plus', { group: 'cta' })]),
    // the page sells the monthly option and the line names no total
    page('en', 'Plus €3.99 /month Buy Plus ' + FILL.en + ' Billed annually, or pay monthly.', [btn('Buy Plus', { group: 'cta' }), btn('Monthly', { prominence: 0.4 })]),
    page('nl', 'Plus 3,99 € / maand Kies Plus ' + FILL.nl + ' Jaarlijks gefactureerd, of betaal maandelijks.', [btn('Kies Plus', { group: 'cta' })])
  ];
  for (const p of quiet) assert.equal(gaps(p, 'billed_upfront').length, 0, p.text.slice(0, 60) + ' -> ' + JSON.stringify(gaps(p)));
});

test('billed upfront: the per-month headline of a yearly plan still fires when a monthly tab exists and the total fits it', () => {
  const p = page('en', 'Monthly Yearly Plus €3.99 /month Buy Plus ' + FILL.en + ' Billed at €47.88 every 12 months.', [btn('Monthly', { prominence: 0.4 }), btn('Yearly', { prominence: 0.4 }), btn('Buy Plus', { group: 'cta' })]);
  assert.equal(gaps(p, 'billed_upfront').length, 1);
  assert.equal(run(p).truthGaps[0].safe.kind, 'monthly');
  assert.equal(run(p).truthGaps[0].safe.text, 'Monthly');
});

// ---------------------------------------------------------------------------------------------------------------
// 12. A real-money amount followed by a billing period is not a virtual currency
// ---------------------------------------------------------------------------------------------------------------
test('virtual currency: "renews at €35.88 every 12 months" and its NL/FR/DE shapes are not a bundle', () => {
  const lines = [
    ['en', 'Billed at €35.88 every 12 months.', 'Billed at €47.88 every 12 months.'],
    ['en', 'Then renews at €35.88 each year.', 'Then renews at €47.88 per year.'],
    ['nl', 'Gefactureerd voor € 35,88 elke 12 maanden.', 'Gefactureerd voor € 47,88 elke 12 maanden.'],
    ['fr', 'Facturé 35,88 € tous les 12 mois.', 'Facturé 47,88 € tous les 12 mois.'],
    ['de', 'Abgerechnet 35,88 € alle 12 Monate.', 'Abgerechnet 47,88 € alle 12 Monate.']
  ];
  for (const [lang, a, b] of lines) {
    const els = [el('price', a, { price: { amount: 35.88, currency: 'EUR' }, layer: 2, prominence: 0 }), el('price', b, { price: { amount: 47.88, currency: 'EUR' }, layer: 2, prominence: 0 })];
    const wallet = { en: 'Add money to your wallet.', nl: 'Saldo opladen in je portemonnee.', fr: 'Rechargez votre portefeuille, votre solde.', de: 'Guthaben aufladen in deiner Geldbörse.' }[lang];
    const snap = page(lang, 'Plans ' + wallet + ' ' + a + ' ' + b, els);
    assert.ok(!codes(snap).includes('virtual_currency'), lang + ': ' + codes(snap).join());
    assert.ok(!codes(snap).includes('odd_bundles'), lang);
  }
});

test('virtual currency: a real gem pack with odd bundles still fires, also next to billing text', () => {
  const shop = 'Gem shop. 80 gems €0.99 500 gems €4.99 1,200 gems €9.99 6,500 gems €49.99. Your wallet balance: 20 gems.';
  assert.ok(codes(page('en', shop, [])).includes('virtual_currency'));
  assert.ok(codes(page('en', shop + ' Gem Pass renews at €4.99 every 30 days.', [])).includes('virtual_currency'));
  assert.ok(codes(page('nl', 'Edelstenen kopen. 80 edelstenen € 0,99 500 edelstenen € 4,99 1.200 edelstenen € 9,99. Je hebt 20 edelstenen op je saldo.', [])).includes('virtual_currency'));
});

// ---------------------------------------------------------------------------------------------------------------
// 13. The agent card names the element, the plan and the safe next step
// ---------------------------------------------------------------------------------------------------------------
test('agent card: each line names its element and plan, and the card offers the safe next step and stays under the limit', () => {
  const snap = page('en', 'Basic €2.99 /month Buy Basic ' + FILL.en + ' Billed at €35.88 every 12 months. Plus €5.99 /month Buy Plus ' + FILL.en + ' Billed at €71.88 every 12 months. Terms and conditions',
    [btn('Buy Basic', { group: 'cta', prominence: 0.8 }), btn('Buy Plus', { group: 'cta', prominence: 0.8 }), link('Terms and conditions', { prominence: 0.1 }), btn('Monthly', { prominence: 0.4 })]);
  const card = guard.agentCard(run(snap));
  assert.ok(card.length <= 1190, String(card.length));
  assert.match(card, /billed_upfront: page says "€5\.99 \/month".*plan "Buy Plus" @button-\d+/);
  assert.match(card, /plan "Buy Basic" @button-\d+/);
  assert.match(card, /Commitment: billed upfront for 12 months \(€/);
  assert.match(card, /Safe next step: choose the monthly-billed option button "Monthly" @button-\d+/);
  assert.ok(!/leave it alone/.test(card));
  // without a monthly option the terms link is the safe step
  const noMonthly = guard.agentCard(run(page('en', snap.text, snap.elements.filter((e) => e.text !== 'Monthly'))));
  assert.match(noMonthly, /Safe next step: read the terms at link "Terms and conditions" @link-\d+/);
});

test('agent card: a cookie choice names the refuse button, says to leave the banner alone when the task does not need it (EN, NL, FR, DE)', () => {
  const mk = (lang, text, accept, reject) => page(lang, text, [btn(accept, { group: 'consent', prominence: 0.9 }), btn(reject, { group: 'consent', layer: 2, prominence: 0.05 })]);
  const cases = [
    ['en', 'We use cookies to show ads. Accept all cookies.', 'Accept all', 'Reject all'],
    ['nl', 'Wij gebruiken cookies voor advertenties. Alles accepteren.', 'Alles accepteren', 'Alles weigeren'],
    ['fr', 'Nous utilisons des cookies pour la publicité. Tout accepter.', 'Tout accepter', 'Tout refuser'],
    ['de', 'Wir verwenden Cookies für Werbung. Alle akzeptieren.', 'Alle akzeptieren', 'Alle ablehnen']
  ];
  for (const [lang, text, accept, reject] of cases) {
    const card = guard.agentCard(run(mk(lang, text, accept, reject)));
    assert.ok(card.includes('on button "' + accept + '" @button-'), lang + '\n' + card);
    assert.match(card, new RegExp('Safe next step: press button "' + reject + '" @button-\\d+'), lang + '\n' + card);
    assert.ok(card.includes('If the user\'s task does not need this element, leave it alone and continue.'), lang);
    assert.ok(card.length <= 1190);
  }
});

test('agent card: no safe element and no cookie finding means no "Safe next step" and no leave-it-alone line', () => {
  const snap = page('en', 'Flash sale! Offer ends in 09:59. Buy now before it is gone.', [el('timer', 'Offer ends in 09:59'), btn('Buy now', { group: 'cta', prominence: 0.9 })]);
  const r = run(snap);
  assert.ok(r.findings.length > 0);
  const card = guard.agentCard(r);
  assert.ok(!/Safe next step/.test(card), card);
  assert.ok(!/leave it alone/.test(card), card);
  assert.match(card, /Agent rule:/);
  // and a clean page is still the short clean card
  assert.match(guard.agentCard(run(page('en', 'About us. We make chairs.', []))), /No manipulation pattern found/);
});

test('agent card: a long list of findings is trimmed before the new lines are dropped', () => {
  const snap = page('en', 'Basic €2.99 /month Buy Basic Billed at €35.88 every 12 months. We use cookies for ads. Accept all. Sale ends in 09:59. Only 2 left in stock!',
    [btn('Accept all', { group: 'consent', prominence: 0.9 }), btn('Reject all', { group: 'consent', layer: 3, prominence: 0.05 }), btn('Buy Basic', { group: 'cta' }), el('timer', 'Sale ends in 09:59'), link('Terms', { prominence: 0.1 })]);
  const card = guard.agentCard(run(snap));
  assert.ok(card.length <= 1190, String(card.length));
  assert.match(card, /Safe next step:/);
  assert.match(card, /Agent rule:/);
});
