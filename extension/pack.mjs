#!/usr/bin/env node
/* Veto extension packer: turns the built extension/ folder into store uploads. Node built-ins only.
   Run after build.mjs:   node build.mjs && node pack.mjs
   Writes to extension/dist/ (git/publish-ignore this folder):
     veto-firefox-<version>.zip   store package for Firefox Add-ons (desktop + Android): the manifest as it is
     veto-chrome-<version>.zip    same files, manifest without browser_specific_settings (Chrome warns on unknown keys)
     veto-source-<version>.zip    source upload for reviewers: extension + ../core + the files that make the tiny-model weights + BUILD.md
     firefox/ and chrome/         the same two packages unpacked, for web-ext lint and "Load unpacked"
   Writes the website download (repo root downloads/, replaced each run, nothing else in downloads/ is touched):
     downloads/veto-extension/      unpacked copy of dist/firefox/
     downloads/veto-extension.zip   the same files, entries named veto-extension/<path>
   Deterministic: sorted file order, fixed timestamps, fixed compression, so two runs give byte-identical zips. */
import { readFileSync, writeFileSync, mkdirSync, rmSync, cpSync, readdirSync, existsSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { deflateRawSync } from 'node:zlib';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, encodePNG, drawIcon, verifyVendor } from './build.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const DIST = join(HERE, 'dist');
const manifest = JSON.parse(readFileSync(join(HERE, 'manifest.json'), 'utf8'));
const VERSION = manifest.version;

// Nothing is packed from a stale or edited vendor copy: its hashes must match ../core, and the manifest must match the build.
const vendorProblems = verifyVendor();
if (vendorProblems.length) {
  console.error('PACK REFUSED: the built extension is not in step with the core:\n  ' + vendorProblems.join('\n  ') + '\nRun: node extension/build.mjs');
  process.exit(1);
}

// ---------- deterministic zip (deflate, forward-slash names, fixed 1980-01-01 timestamp) ----------
function zip(entries) {                       // entries: [{ name, data: Buffer }]
  entries = [...entries].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const DOS_TIME = 0, DOS_DATE = (0 << 9) | (1 << 5) | 1;   // 1980-01-01 00:00:00
  const locals = [], centrals = [];
  let offset = 0;
  for (const { name, data } of entries) {
    const nameBuf = Buffer.from(name, 'utf8');
    const packed = deflateRawSync(data, { level: 9 });
    const useDeflate = packed.length < data.length;
    const body = useDeflate ? packed : data;
    const crc = crc32(data) >>> 0;
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x0800, 6);
    lh.writeUInt16LE(useDeflate ? 8 : 0, 8); lh.writeUInt16LE(DOS_TIME, 10); lh.writeUInt16LE(DOS_DATE, 12);
    lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(body.length, 18); lh.writeUInt32LE(data.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26); lh.writeUInt16LE(0, 28);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0x0800, 8);
    ch.writeUInt16LE(useDeflate ? 8 : 0, 10); ch.writeUInt16LE(DOS_TIME, 12); ch.writeUInt16LE(DOS_DATE, 14);
    ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(body.length, 20); ch.writeUInt32LE(data.length, 24);
    ch.writeUInt16LE(nameBuf.length, 28); ch.writeUInt32LE(0o100644 << 16 >>> 0, 38); ch.writeUInt32LE(offset, 42);
    locals.push(lh, nameBuf, body); centrals.push(ch, nameBuf);
    offset += 30 + nameBuf.length + body.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

function walk(dir, out = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
}
const rel = (base, p) => relative(base, p).replace(/\\/g, '/');
const read = (p) => readFileSync(p);

// ---------- store package: an explicit allowlist of what the extension needs at run time ----------
// A file is packed only when it matches one of these. Anything else in the folder (developer notes, tests, build scripts, dist/,
// source art, dotfiles, editor and OS leftovers, the internal lab) is never packed, whatever else ends up in the workspace.
// lab/ and lib/lab.js are the internal Veto Lab (see lab/build-lab.mjs): never in a store or source package.
const isLab = (f) => f === 'lib/lab.js' || f.startsWith('lab/');
const PACKAGE_ALLOW = [
  /^(manifest\.json|content\.js|popup\.html|popup\.js|options\.html|options\.js|ui\.css|LICENSE|PRIVACY\.md)$/,
  /^_locales\/[a-z]{2}(?:_[A-Z]{2})?\/messages\.json$/,
  /^icons\/icon-\d+\.png$/,
  /^lib\/[a-z-]+\.js$/,
  /^vendor\/(?:veto-[a-z0-9-]+\.js|SOURCES\.json)$/
];
const PACKAGE_DENY = (f) => isLab(f) || f === 'vendor/veto-guard.js';   // agent-only, nothing in the extension loads it
const packageFiles = walk(HERE).map((p) => rel(HERE, p)).filter((f) => !PACKAGE_DENY(f) && PACKAGE_ALLOW.some((re) => re.test(f))).sort();
// every file the manifest points at must be in the package
{
  const refs = new Set(['manifest.json']);
  const add = (v) => { if (typeof v === 'string' && v && !/^(https?:|__MSG)/.test(v)) refs.add(v.replace(/^\.?\//, '')); };
  (manifest.content_scripts || []).forEach((c) => (c.js || []).concat(c.css || []).forEach(add));
  add(manifest.action && manifest.action.default_popup); add(manifest.options_ui && manifest.options_ui.page); add(manifest.options_page);
  for (const set of [manifest.icons, manifest.action && manifest.action.default_icon]) if (set) Object.values(set).forEach(add);
  const absent = [...refs].filter((f) => !packageFiles.includes(f));
  if (absent.length) { console.error('PACK REFUSED: the manifest names files that are not in the package: ' + absent.join(', ')); process.exit(1); }
}

function storeEntries(chrome) {
  return packageFiles.map((name) => {
    let data = read(join(HERE, name));
    if (chrome && name === 'manifest.json') {
      const m = JSON.parse(data.toString('utf8'));
      delete m.browser_specific_settings;
      data = Buffer.from(JSON.stringify(m, null, 2) + '\n');
    }
    return { name, data };
  });
}

// ---------- source package (AMO "source code" upload) ----------
// Explicit inclusion list. Every archive entry must match one of these patterns, or the pack stops (nothing unexplained rides along).
const MODEL_FILES = ['train.mjs', 'split.mjs', 'split-frozen.json', 'build-corpus.mjs', 'corpus.jsonl', 'challenge-src.txt', 'metrics.json', 'README.md'];
const SOURCE_ALLOW = [
  ...PACKAGE_ALLOW,
  /^(build|verify|pack)\.mjs$/, /^README\.md$/, /^icons\/veto-mark\.svg$/, /^vendor\/veto-guard\.js$/,
  /^test\/[A-Za-z0-9_-][A-Za-z0-9_.-]*$/
];
const SOURCE_NAME_OK = [
  /^veto-source\/extension\/(.+)$/,   // checked below against SOURCE_ALLOW
  /^veto-source\/core\/veto-[a-z0-9-]+\.js$/,
  new RegExp('^veto-source/model/(?:' + MODEL_FILES.map((n) => n.replace(/[.]/g, '\\.')).join('|') + ')$'),
  /^veto-source\/model\/corpus-src\/[a-z_]+\.txt$/,
  /^veto-source\/BUILD\.md$/
];
function sourceEntries() {
  const out = [];
  const add = (base, f, prefix) => out.push({ name: prefix + rel(base, f), data: read(f) });
  for (const p of walk(HERE)) { const f = rel(HERE, p); if (!isLab(f) && SOURCE_ALLOW.some((re) => re.test(f))) add(HERE, p, 'veto-source/extension/'); }
  for (const f of walk(join(ROOT, 'core')).filter((p) => /^core\/veto-[a-z0-9-]+\.js$/.test(rel(ROOT, p)))) add(ROOT, f, 'veto-source/');
  for (const n of MODEL_FILES) {
    const f = join(ROOT, 'model', n);
    if (!existsSync(f)) throw new Error('missing model file ' + n);
    add(ROOT, f, 'veto-source/');
  }
  // the frozen train/test membership: training silently falls back to the rank split without it, so it must be present and valid
  {
    const fr = JSON.parse(read(join(ROOT, 'model', 'split-frozen.json')).toString('utf8'));
    if (!fr || !Array.isArray(fr.test) || !fr.test.length || typeof fr.seed !== 'number') throw new Error('model/split-frozen.json is not a valid frozen split');
  }
  for (const f of walk(join(ROOT, 'model', 'corpus-src')).filter((p) => /\.txt$/.test(p))) add(ROOT, f, 'veto-source/');
  out.push({ name: 'veto-source/BUILD.md', data: read(join(HERE, 'BUILD.md')) });
  const bad = out.filter((e) => {
    const m = SOURCE_NAME_OK.map((re) => re.exec(e.name)).find(Boolean);
    if (!m) return true;
    return e.name.startsWith('veto-source/extension/') && !SOURCE_ALLOW.some((re) => re.test(m[1]));
  });
  if (bad.length) throw new Error('unexpected entries in the source package: ' + bad.map((e) => e.name).join(', '));
  return out;
}

// ---------- write ----------
rmSync(DIST, { recursive: true, force: true });
mkdirSync(DIST, { recursive: true });
const jobs = [
  [`veto-firefox-${VERSION}.zip`, storeEntries(false)],
  [`veto-chrome-${VERSION}.zip`, storeEntries(true)],
  [`veto-source-${VERSION}.zip`, sourceEntries()]
];
for (const [name, entries] of jobs) {
  const buf = zip(entries);
  writeFileSync(join(DIST, name), buf);
  console.log(`${name.padEnd(28)} ${String(buf.length).padStart(8)} B  ${entries.length} files  sha256 ${createHash('sha256').update(buf).digest('hex')}`);
}
for (const [dir, chrome] of [['firefox', false], ['chrome', true]]) {
  for (const { name, data } of storeEntries(chrome)) {
    const p = join(DIST, dir, name);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, data);
  }
}
console.log('unpacked copies: dist/firefox, dist/chrome');
// website download: the Firefox package, unpacked and zipped. Only these two paths in downloads/ are ever replaced.
const SITE_DIR = join(ROOT, 'downloads', 'veto-extension');
const SITE_ZIP = join(ROOT, 'downloads', 'veto-extension.zip');
rmSync(SITE_DIR, { recursive: true, force: true });
cpSync(join(DIST, 'firefox'), SITE_DIR, { recursive: true });
const siteFiles = walk(join(DIST, 'firefox'));
writeFileSync(SITE_ZIP, zip(siteFiles.map((p) => ({ name: 'veto-extension/' + rel(join(DIST, 'firefox'), p), data: read(p) }))));
console.log(`site  ${rel(ROOT, SITE_ZIP)} (${siteFiles.length} files, version ${VERSION})`);
// pack wipes dist/, so the internal lab variant is written again (only where its builder exists).
if (existsSync(join(HERE, 'lab', 'build-lab.mjs'))) {
  const { buildLab } = await import('./lab/build-lab.mjs');
  buildLab({ HERE, encodePNG, drawIcon, log: console.log });
}
