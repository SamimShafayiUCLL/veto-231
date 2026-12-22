// Veto in front of a Playwright agent: ask before every click, on the page as it is now (ticks, typed values, open shadow roots).
//
//   import { guardedClick } from './agent/playwright.mjs';
//   const r = await guardedClick(page, page.getByRole('button', { name: 'Pay now' }), { goal, ask });
//
// ask(answer) is your question to the person; only a promise of exactly true clicks. r.clicked says whether it clicked.
// Nothing is installed or downloaded: it takes the page object you already have. Node built-ins only.
//
// Where the engine runs. In Chromium it runs in an isolated world (made over the DevTools protocol): it reads the same DOM, but the
// page's scripts cannot see it, replace it or change the built-ins it uses. Playwright offers no public isolated world, and other
// browsers have no such protocol here, so there (or with { world: 'page' }) it is loaded into the page itself, where a hostile page
// could tamper with it. The answer says which was used (r.world).

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const CORE_DIR = process.env.VETO_CORE_DIR ? path.resolve(process.env.VETO_CORE_DIR) : path.resolve(here, '..', 'core');
const FILES = ['veto-i18n.js', 'veto-tiny-weights.js', 'veto-tiny.js', 'veto-core.js', 'veto-guard.js', 'veto-sensor.js'];
let sources = null;
const engine = () => sources || (sources = FILES.map((f) => fs.readFileSync(path.join(CORE_DIR, f), 'utf8')));

const SAY = {
  gone: { en: 'The control is not on the page, or more than one matches. Nothing was clicked.', nl: 'Het element staat niet op de pagina, of er zijn er meer. Er is niets aangeklikt.', fr: 'L’élément n’est pas sur la page, ou plusieurs correspondent. Rien n’a été cliqué.', de: 'Das Element ist nicht auf der Seite, oder es passen mehrere. Nichts wurde angeklickt.' },
  frame: { en: 'This control is inside a frame. Veto reads the top page only, so it cannot check it. Nothing was clicked.', nl: 'Dit element staat in een frame. Veto leest alleen de hoofdpagina en kan het niet controleren. Er is niets aangeklikt.', fr: 'Cet élément est dans un cadre. Veto ne lit que la page principale et ne peut pas le vérifier. Rien n’a été cliqué.', de: 'Dieses Element liegt in einem Frame. Veto liest nur die Hauptseite und kann es nicht prüfen. Nichts wurde angeklickt.' },
  unread: { en: 'Veto could not read this control on the page. Nothing was clicked.', nl: 'Veto kon dit element niet op de pagina lezen. Er is niets aangeklikt.', fr: 'Veto n’a pas pu lire cet élément sur la page. Rien n’a été cliqué.', de: 'Veto konnte dieses Element nicht auf der Seite lesen. Nichts wurde angeklickt.' },
  unknown: { en: 'Veto cannot tell which control this click presses. Check with the user first.', nl: 'Veto kan niet zien welke knop deze klik indrukt. Vraag het eerst aan de gebruiker.', fr: 'Veto ne sait pas quel bouton ce clic actionne. Demandez d’abord à l’utilisateur.', de: 'Veto kann nicht erkennen, welche Schaltfläche dieser Klick drückt. Frag zuerst die Nutzerin oder den Nutzer.' },
  changed: { en: 'The page changed while the question was open. Nothing was clicked: ask again.', nl: 'De pagina veranderde terwijl de vraag openstond. Er is niets aangeklikt: vraag het opnieuw.', fr: 'La page a changé pendant la question. Rien n’a été cliqué : redemandez.', de: 'Die Seite hat sich während der Frage geändert. Nichts wurde angeklickt: frag erneut.' },
  failed: { en: 'The click did not go through.', nl: 'De klik is niet gelukt.', fr: 'Le clic n’a pas abouti.', de: 'Der Klick ist nicht durchgegangen.' }
};
const refuse = (why, extra) => Object.assign({ verdict: 'block', needsConfirmation: false, reasons: [why], saferAction: null, card: '', target: null, clicked: false }, extra);

// ---- runs inside the page (isolated world or page): no outside names ---------------------------------------------------------------
function arm(name) {
  const hits = globalThis.__vetoHits || (globalThis.__vetoHits = {});
  addEventListener(name, (e) => { hits[name] = e.composedPath()[0]; }, { capture: true, once: true });
}

// The answer for the element that reported itself under `name`.
function judgeHit(name, goal) {
  const el = globalThis.__vetoHits && globalThis.__vetoHits[name];
  if (!el || !el.isConnected) return { lost: true };
  const V = globalThis.Veto, root = document.body;
  const snap = V.sensor.snapshot(root, { url: location.href, title: document.title, pageMarks: false });
  const rows = new Map();
  for (const row of snap.elements) {
    if (row.role === 'text' || row.role === 'price' || row.role === 'timer') continue;
    const node = V.sensor.elementOf(root, row.id);
    if (node) rows.set(node, row);
  }
  const up = (n) => n.parentElement || (n.getRootNode() && n.getRootNode().host) || null;
  const around = (n, stop) => {
    for (; n && n !== root; n = up(n)) {
      if (rows.has(n)) return rows.get(n);
      if (n.tagName === 'LABEL' && n.control && rows.has(n.control)) return rows.get(n.control);
      if (n === stop) break;
    }
    return null;
  };
  // the control itself or the one around it; else whatever lies where the click lands (the middle of the element)
  let row = around(el);
  const box = el.getBoundingClientRect();
  if (!row) {
    const x = box.left + box.width / 2, y = box.top + box.height / 2;
    let at = document.elementFromPoint(x, y);
    while (at && at.shadowRoot && at.shadowRoot.elementFromPoint(x, y) && at.shadowRoot.elementFromPoint(x, y) !== at) at = at.shadowRoot.elementFromPoint(x, y);
    let inside = false;
    for (let n = at; n; n = up(n)) if (n === el) inside = true;
    if (inside) row = around(at, el);
  }
  const rect = { x: box.left, y: box.top, width: box.width, height: box.height };
  if (!row) return { rect: rect, unmatched: true };
  const g = V.guard.check({ snapshot: snap, goal: goal, action: { type: 'click', elementId: row.id } });
  const safer = g.saferAction && snap.elements.find((e) => e.id === g.saferAction.elementId);
  return {
    rect: rect,
    verdict: g.verdict,
    needsConfirmation: g.needsConfirmation === true,
    reasons: g.reasons,
    saferAction: safer ? { role: safer.role, text: safer.text, why: g.saferAction.why } : null,
    card: V.guard.agentCard(g.report),
    target: { role: row.role, text: row.text },
    // what the person is asked about: the control, what is ticked and the amounts shown (clocks are left out)
    state: JSON.stringify([location.href, row.role, row.text, row.price || null,
      snap.elements.filter((e) => e.checked === true).map((e) => e.text), snap.elements.filter((e) => e.role === 'price').map((e) => e.text)])
  };
}

// ---- where the engine lives ---------------------------------------------------------------------------------------------------------
const worlds = new WeakMap();   // page -> { cdp, contextId, mark }

async function isolatedWorld(page) {
  let w = worlds.get(page);
  const run = async (expression) => {
    const r = await w.cdp.send('Runtime.evaluate', { expression: expression, contextId: w.contextId, returnByValue: true });
    if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text);
    return r.result.value;
  };
  // A navigation throws the world away. The mark is a secret only our world holds, so a reused context number cannot pass for it.
  if (w && await run('globalThis.__vetoMark').then((m) => m === w.mark, () => false)) return run;
  const cdp = w ? w.cdp : await page.context().newCDPSession(page);
  const tree = await cdp.send('Page.getFrameTree');
  const made = await cdp.send('Page.createIsolatedWorld', { frameId: tree.frameTree.frame.id, worldName: 'veto' });
  w = { cdp: cdp, contextId: made.executionContextId, mark: crypto.randomUUID() };
  for (const src of engine()) await run(src + '\n;void 0');
  await run('globalThis.__vetoMark = ' + JSON.stringify(w.mark));
  worlds.set(page, w);
  return run;
}

async function pageWorld(page) {
  if (!await page.evaluate(() => !!globalThis.__vetoLoaded)) {
    await page.evaluate(() => { globalThis.Veto = {}; });   // whatever the page had under this name is not the engine
    for (const src of engine()) await page.evaluate(src + '\n;void 0');
    await page.evaluate(() => { globalThis.__vetoLoaded = true; });
  }
  return (expression) => page.evaluate(expression);
}

async function worldFor(page, want) {
  if (want !== 'page' && page.context().browser() && page.context().browser().browserType().name() === 'chromium') {
    try { return { run: await isolatedWorld(page), name: 'isolated' }; } catch (e) { if (want === 'isolated') throw e; }
  }
  return { run: await pageWorld(page), name: 'page' };
}

// Judge exactly the element the handle holds: it sends an event that only our listener knows, and the box it reports must be the box
// the browser gives for the handle (so a page cannot pass another element off as this one).
async function read(world, handle, goal) {
  for (let tries = 0; tries < 3; tries++) {
    const name = 'veto-' + crypto.randomUUID();
    await world.run('(' + arm + ')(' + JSON.stringify(name) + ')');
    await handle.evaluate((el, n) => el.dispatchEvent(new Event(n, { composed: true })), name);
    const out = await world.run('(' + judgeHit + ')(' + JSON.stringify(name) + ',' + JSON.stringify(goal) + ')');
    if (out.lost) return null;
    const a = await handle.boundingBox(), b = out.rect;
    if (a && Math.abs(a.x + a.width / 2 - b.x - b.width / 2) <= 4 && Math.abs(a.y + a.height / 2 - b.y - b.height / 2) <= 4 &&
        Math.abs(a.width - b.width) <= Math.max(4, a.width * 0.1) && Math.abs(a.height - b.height) <= Math.max(4, a.height * 0.1)) return out;
  }
  return null;
}

/**
 * guardedClick(page, locator, { goal, ask, timeout, world, click })
 * goal: what the user asked for, in their words. ask(answer) -> Promise<boolean>. timeout: ms to find the control (default 5000).
 * click: options passed to Playwright's click. world: 'page' to skip the isolated world.
 * Returns { verdict, needsConfirmation, reasons, saferAction, card, target, clicked, world }. saferAction is a lead, not an order:
 * click it through guardedClick too. A control Veto cannot find, read or reach (a frame) is refused.
 */
export async function guardedClick(page, locator, opts = {}) {
  const goal = String(opts.goal || ''), timeout = opts.timeout === undefined ? 5000 : opts.timeout;
  let handle;
  try { handle = await locator.elementHandle({ timeout: timeout }); } catch (e) { return refuse(SAY.gone, { detail: e.message }); }
  if (!handle) return refuse(SAY.gone);
  try {
    if (await handle.ownerFrame() !== page.mainFrame() || /^i?frame$/i.test(await handle.evaluate((el) => el.tagName))) return refuse(SAY.frame);
    let world, first;
    try {
      await handle.scrollIntoViewIfNeeded({ timeout: timeout });
      world = await worldFor(page, opts.world);
      first = await read(world, handle, goal);
    } catch (e) { return refuse(SAY.unread, { detail: e.message }); }
    if (!first) return refuse(SAY.unread);
    const answer = first.unmatched
      ? { verdict: 'warn', needsConfirmation: true, reasons: [SAY.unknown], saferAction: null, card: '', target: null }
      : { verdict: first.verdict, needsConfirmation: first.needsConfirmation, reasons: first.reasons, saferAction: first.saferAction, card: first.card, target: first.target };
    answer.world = world.name;
    const done = (clicked, extra) => Object.assign({}, answer, { clicked: clicked }, extra);

    if (answer.verdict !== 'allow' && answer.verdict !== 'warn') return done(false);
    if (answer.needsConfirmation) {
      if (typeof opts.ask !== 'function' || await opts.ask(done(false)) !== true) return done(false);
      // The person takes time and the page does not wait: read it again before the click.
      let again = null;
      try { world = await worldFor(page, opts.world); again = await read(world, handle, goal); } catch (e) { again = null; }
      if (!again || !!again.unmatched !== !!first.unmatched || again.verdict === 'block' || again.state !== first.state) {
        return done(false, { verdict: 'block', needsConfirmation: false, reasons: [SAY.changed].concat((again && again.reasons) || []) });
      }
    }
    try { await handle.click(Object.assign({ timeout: timeout }, opts.click)); } catch (e) { return done(false, { reasons: [SAY.failed].concat(answer.reasons), detail: e.message }); }
    return done(true);
  } finally {
    await handle.dispose().catch(() => {});
  }
}
