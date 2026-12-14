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
import { crc32, encodePNG, drawIcon } from './build.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const DIST = join(HERE, 'dist');
const manifest = JSON.parse(readFileSync(join(HERE, 'manifest.json'), 'utf8'));
const VERSION = manifest.version;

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

// ---------- store package: what the extension needs at run time, nothing else ----------
// Left out on purpose: test/ (developer test pages), build.mjs, verify.mjs, pack.mjs, dist/, README.md (developer notes),
// vendor/veto-guard.js (agent-only, nothing in the extension loads it), icons/veto-mark.svg (source art, not referenced).
// lab/ and lib/lab.js are the internal Veto Lab (see lab/build-lab.mjs): never in a store or source package.
const isLab = (f) => f === 'lib/lab.js' || f.startsWith('lab/');
const EXCLUDE = (f) => isLab(f) || f.startsWith('test/') || f.startsWith('dist/') || f.startsWith('node_modules/') ||
  ['build.mjs', 'verify.mjs', 'pack.mjs', 'BUILD.md', 'README.md', 'STORE-CHECKLIST-dev.md', 'vendor/veto-guard.js', 'icons/veto-mark.svg'].includes(f) ||
  /(^|\/)(\.|Thumbs\.db)/.test(f) || /\.(map|log|tmp)$/.test(f);
const packageFiles = walk(HERE).map((p) => rel(HERE, p)).filter((f) => !EXCLUDE(f));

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
const MODEL_FILES = ['train.mjs', 'split.mjs', 'build-corpus.mjs', 'corpus.jsonl', 'challenge-src.txt', 'metrics.json', 'README.md'];
function sourceEntries() {
  const out = [];
  const add = (base, f, prefix) => out.push({ name: prefix + rel(base, f), data: read(f) });
  const extFiles = walk(HERE).filter((p) => { const f = rel(HERE, p); return !f.startsWith('dist/') && !f.startsWith('node_modules/') && !isLab(f) && f !== 'STORE-CHECKLIST-dev.md' && f !== 'BUILD.md'; });
  for (const f of extFiles) add(HERE, f, 'veto-source/extension/');
  for (const f of walk(join(ROOT, 'core'))) add(ROOT, f, 'veto-source/');
  for (const n of MODEL_FILES) { const f = join(ROOT, 'model', n); if (existsSync(f)) add(ROOT, f, 'veto-source/'); else throw new Error('missing model file ' + n); }
  for (const f of walk(join(ROOT, 'model', 'corpus-src'))) add(ROOT, f, 'veto-source/');
  out.push({ name: 'veto-source/BUILD.md', data: read(join(HERE, 'BUILD.md')) });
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
