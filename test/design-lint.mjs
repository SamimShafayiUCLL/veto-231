// Design lint: checks the shipped UI files against the "Never" list in DESIGN.md (calm v2).
//
//   node test/design-lint.mjs            # prints every hit, exit 1 if any
//
// Scans app/*.js, core/veto-sensor.js, index.html, ai.html, privacy.html, assets/veto.css and extension/*.{html,css,js}.
// scenes/ is exempt: the fictional shops are loud on purpose.
//
// Style rules (checked in code and in CSS strings, comments removed):
//   uppercase        text-transform:uppercase
//   tracking         letter-spacing above .02em (or .3px)
//   pill             border-radius of 999px or more (allowed: the .xray handle, the overlay's numbered marker)
//   gradient         linear-/radial-/conic-gradient
//   shadow           box-shadow other than none (allowed: the pause sheet, the phone frame)
//   yellow           the v1 highlighter #ffe14d
//   emoji            pictographs, sparkles, the emoji variation selector
// Copy rules (checked in string literals of JS and in the text of HTML, comments removed):
//   marketing        seamless, powerful, unlock, revolutioni*, cutting-edge, AI-powered, empower, harness
//   emdash           an em dash in user-facing text
//   exclaim          an exclamation mark after a word in user-facing text
//
// An allowed exception carries a marker on the same line: /* lint-allow: <rule> (reason) */ or // lint-allow: <rule>.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rel = (p) => path.relative(ROOT, p).split(path.sep).join('/');
const list = (dir, re) => fs.readdirSync(path.join(ROOT, dir)).filter((f) => re.test(f)).map((f) => path.join(ROOT, dir, f));

const files = [
  ...list('app', /\.js$/),
  path.join(ROOT, 'core/veto-sensor.js'),
  path.join(ROOT, 'index.html'),
  path.join(ROOT, 'ai.html'),
  path.join(ROOT, 'privacy.html'),
  path.join(ROOT, 'assets/veto.css'),
  ...list('extension', /\.(html|css|js)$/),
];

// ---- tokenizers -------------------------------------------------------------------------------------------
// Returns { code, strings } where code is the source with comments blanked (newlines kept, so offsets map to
// lines) and strings is a list of { start, text } for every string literal and template chunk.
function lexJs(src) {
  const out = src.split('');
  const strings = [];
  const blank = (a, b) => { for (let k = a; k < b; k++) if (out[k] !== '\n' && out[k] !== '\r') out[k] = ' '; };
  let i = 0, prev = ''; // prev = last significant code char (for regex detection)
  const tplStack = []; // brace depth per open template ${
  let braceDepth = 0;
  const regexOk = () => prev === '' || /[(,=:[!&|?{};+\-*%<>~^]/.test(prev) || /\b(?:return|typeof|case|in|of|void|delete|throw|new)$/.test(src.slice(Math.max(0, i - 8), i).trimEnd());
  function readTemplate(start) { // start at char after ` (or after } closing a ${)
    let j = start, chunk = '';
    while (j < src.length) {
      const c = src[j];
      if (c === '\\') { chunk += src.slice(j, j + 2); j += 2; continue; }
      if (c === '`') { strings.push({ start, text: chunk }); return { end: j + 1, open: false }; }
      if (c === '$' && src[j + 1] === '{') { strings.push({ start, text: chunk }); return { end: j + 2, open: true }; }
      chunk += c; j++;
    }
    strings.push({ start, text: chunk });
    return { end: j, open: false };
  }
  while (i < src.length) {
    const c = src[i], n = src[i + 1];
    if (c === '/' && n === '/') { const e = src.indexOf('\n', i); const end = e < 0 ? src.length : e; blank(i, end); i = end; continue; }
    if (c === '/' && n === '*') { const e = src.indexOf('*/', i + 2); const end = e < 0 ? src.length : e + 2; blank(i, end); i = end; continue; }
    if (c === '"' || c === "'") {
      let j = i + 1, text = '';
      while (j < src.length && src[j] !== c && src[j] !== '\n') { if (src[j] === '\\') { text += src.slice(j, j + 2); j += 2; continue; } text += src[j]; j++; }
      strings.push({ start: i + 1, text }); i = j + 1; prev = c; continue;
    }
    if (c === '`') { const r = readTemplate(i + 1); if (r.open) tplStack.push(braceDepth); i = r.end; prev = '`'; continue; }
    if (c === '/' && regexOk()) {
      let j = i + 1, inClass = false;
      while (j < src.length && src[j] !== '\n') {
        if (src[j] === '\\') { j += 2; continue; }
        if (src[j] === '[') inClass = true; else if (src[j] === ']') inClass = false;
        else if (src[j] === '/' && !inClass) break;
        j++;
      }
      j++; while (/[a-z]/i.test(src[j] || '')) j++;
      i = j; prev = 'r'; continue;
    }
    if (c === '{') braceDepth++;
    if (c === '}') {
      if (tplStack.length && tplStack[tplStack.length - 1] === braceDepth) {
        tplStack.pop(); const r = readTemplate(i + 1); if (r.open) tplStack.push(braceDepth); i = r.end; prev = '`'; continue;
      }
      braceDepth--;
    }
    if (!/\s/.test(c)) prev = c;
    i++;
  }
  return { code: out.join(''), strings };
}

function lexCss(src) {
  return { code: src.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' ')), strings: [] };
}

function lexHtml(src) {
  const code = src.replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ' '));
  const strings = [];
  // visible text and the attributes people read (title, aria-label, alt, placeholder, content of meta description)
  const noScript = code.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, (m) => m.replace(/[^\n]/g, ' '));
  for (const m of noScript.matchAll(/>([^<]+)</g)) strings.push({ start: m.index + 1, text: m[1] });
  for (const m of noScript.matchAll(/\b(?:title|aria-label|alt|placeholder)="([^"]*)"/g)) strings.push({ start: m.index, text: m[1] });
  return { code, strings };
}

// ---- rules -----------------------------------------------------------------------------------------------------
const styleRules = [
  ['uppercase', /text-transform\s*:\s*uppercase|textTransform\s*=\s*['"`]uppercase/gi],
  ['tracking', /letter-spacing\s*:\s*\+?(\d*\.?\d+)(em|px|rem)/gi, (m) => (m[2] === 'px' ? +m[1] > 0.3 : +m[1] > 0.02)],
  ['pill', /border-radius\s*:\s*[^;}"'`]*?\b9{3,}\d*px/gi],
  ['gradient', /\b(?:repeating-)?(?:linear|radial|conic)-gradient\s*\(/gi],
  ['shadow', /box-shadow\s*:\s*(?!none\b)[^;}"'`]+|boxShadow\s*=\s*['"`](?!none)/gi],
  ['yellow', /#ffe14d/gi],
  ['emoji', /[\u{1F000}-\u{1FAFF}\u{2728}\u{2B50}\u{2B55}\u{FE0F}]/gu],
];
const copyRules = [
  ['marketing', /\b(?:seamless(?:ly)?|powerful|unlock(?:s|ed|ing)?|revolutioni[sz]\w*|cutting[- ]edge|AI[- ]powered|empower\w*|harness(?:es|ing)?)\b/gi],
  ['emdash', /—/g],
  ['exclaim', /[\p{L}\p{N})'"’”]!(?=[\s<'"`”)]|$)/gu],
];

const lineOf = (src, idx) => { let n = 1; for (let k = 0; k < idx; k++) if (src.charCodeAt(k) === 10) n++; return n; };
const hits = [];
for (const f of files) {
  if (!fs.existsSync(f)) continue;
  const src = fs.readFileSync(f, 'utf8');
  const lines = src.split('\n');
  const ext = path.extname(f);
  const { code, strings } = ext === '.js' ? lexJs(src) : ext === '.css' ? lexCss(src) : lexHtml(src);
  const allowed = (line, rule) => new RegExp('lint-allow:[^\\n]*\\b' + rule + '\\b').test(lines[line - 1] || '');
  const add = (rule, idx, snippet) => {
    const line = lineOf(src, idx);
    if (allowed(line, rule)) return;
    hits.push({ file: rel(f), line, rule, snippet: snippet.replace(/\s+/g, ' ').trim().slice(0, 90) });
  };
  for (const [rule, re, test] of styleRules) {
    for (const m of code.matchAll(re)) if (!test || test(m)) add(rule, m.index, code.slice(Math.max(0, m.index - 20), m.index + 60));
  }
  for (const s of strings) {
    for (const [rule, re] of copyRules) {
      for (const m of s.text.matchAll(re)) {
        const at = s.start + m.index;
        add(rule, at, s.text.slice(Math.max(0, m.index - 40), m.index + 40));
      }
    }
  }
}

const byRule = {};
for (const h of hits) byRule[h.rule] = (byRule[h.rule] || 0) + 1;
for (const h of hits) console.log(`  ${h.file}:${h.line}  [${h.rule}]  ${h.snippet}`);
console.log(`\n${files.length} files scanned, ${hits.length} hit(s)` + (hits.length ? ': ' + Object.entries(byRule).map(([k, v]) => k + ' ' + v).join(', ') : ''));
process.exit(hits.length ? 1 : 0);
