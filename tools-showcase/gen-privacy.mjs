// privacy.html is made from extension/PRIVACY.md, so the page the stores link to and the text inside the extension are the same words.
// Run: node tools-showcase/gen-privacy.mjs   (test/privacy-page.test.mjs fails when it was forgotten)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function inline(s) {
  return s.split(/(`[^`]*`)/).map((p) => /^`.*`$/.test(p) ? '<code>' + esc(p.slice(1, -1)) + '</code>'
    : esc(p).replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
      .replace(/https:\/\/[^\s)&]+[^\s).,&]/g, (u) => '<a href="' + u + '" rel="noopener">' + u.replace(/^https:\/\//, '') + '</a>')
      .replace(/"([^"]*)"/g, (m, q, i, all) => /<a [^>]*$/.test(all.slice(0, i)) ? m : '“' + q + '”').replace(/(\w)'(\w)/g, '$1’$2')).join('');
}
// a cell bar inside `code` is part of the code
const cells = (l) => l.trim().replace(/^\||\|$/g, '').split(/\|(?=(?:[^`]*`[^`]*`)*[^`]*$)/).map((c) => c.trim());
export function mainHtml(md) {
  const L = md.replace(/\r\n/g, '\n').split('\n'), out = [];
  for (let i = 0; i < L.length;) {
    const l = L[i];
    if (!l.trim()) { i++; continue; }
    if (/^# /.test(l)) { i++; continue; }                                   // the page head has the title
    if (/^Short version: /.test(l)) { while (L[i] && L[i].trim()) i++; continue; }   // and the short version, as its lede
    let m = l.match(/^(#{2,3}) (.*)/);
    if (m) { out.push(`    <h${m[1].length}>${inline(m[2])}</h${m[1].length}>`); i++; continue; }
    if (/^```/.test(l)) { const c = []; i++; while (!/^```/.test(L[i])) c.push(L[i++]); i++; out.push('    <pre><code>' + esc(c.join('\n')) + '</code></pre>'); continue; }
    if (/^\|/.test(l)) {
      const head = cells(l), rows = []; i += 2;
      while (/^\|/.test(L[i] || '')) rows.push(cells(L[i++]));
      out.push('    <div class="tbl"><table>\n      <thead><tr>' + head.map((c) => '<th scope="col">' + inline(c) + '</th>').join('') + '</tr></thead>\n      <tbody>\n' +
        rows.map((r) => '        <tr>' + r.map((c) => '<td>' + inline(c) + '</td>').join('') + '</tr>').join('\n') + '\n      </tbody>\n    </table></div>');
      continue;
    }
    const p = []; while (L[i] && L[i].trim() && !/^(#|\||```)/.test(L[i])) p.push(L[i++].trim());
    out.push('    <p>' + inline(p.join(' ')) + '</p>');
  }
  return out.join('\n');
}
export const lede = (md) => inline(md.replace(/\r\n/g, '\n').match(/^Short version: ([\s\S]*?)\n\n/m)[1].replace(/\n/g, ' ').replace(/\*\*/g, ''));
const A = '<!-- from extension/PRIVACY.md: tools-showcase/gen-privacy.mjs -->', B = '<!-- end -->';
export function build(page, md) {
  const i = page.indexOf(A), j = page.indexOf(B);
  if (i < 0 || j < i) throw new Error('privacy.html has no generated part');
  return (page.slice(0, i + A.length) + '\n' + mainHtml(md) + '\n    ' + page.slice(j)).replace(/<p class="lede">[\s\S]*?<\/p>/, () => '<p class="lede">' + lede(md) + '</p>');
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const f = path.join(ROOT, 'privacy.html');
  fs.writeFileSync(f, build(fs.readFileSync(f, 'utf8'), fs.readFileSync(path.join(ROOT, 'extension/PRIVACY.md'), 'utf8')));
  console.log('privacy.html written from extension/PRIVACY.md');
}
