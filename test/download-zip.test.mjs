// The website download must match the current extension build. Run: node --test test/download-zip.test.mjs
// Parses downloads/veto-extension.zip with Node built-ins only (no unzip tool needed).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const EXT = path.join(ROOT, 'extension');
const ZIP = path.join(ROOT, 'downloads', 'veto-extension.zip');
const PREFIX = 'veto-extension/';
const stale = (msg) => `${msg}. downloads/veto-extension.zip is stale: run \`node extension/build.mjs && node extension/pack.mjs\``;

function readZip(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  assert.ok(eocd >= 0, stale('zip has no end-of-central-directory record'));
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const entries = [];
  for (let n = 0; n < count; n++) {
    assert.equal(buf.readUInt32LE(p), 0x02014b50, stale('bad central directory header'));
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const usize = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    p += 46 + nameLen + extraLen + commentLen;
    assert.equal(buf.readUInt32LE(local), 0x04034b50, stale(`bad local header for ${name}`));
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(start, start + csize);
    const data = method === 8 ? zlib.inflateRawSync(raw) : method === 0 ? raw : null;
    assert.ok(data, stale(`unsupported compression method ${method} for ${name}`));
    assert.equal(data.length, usize, stale(`size mismatch for ${name}`));
    entries.push({ name, data });
  }
  return entries;
}

const entries = fs.existsSync(ZIP) ? readZip(fs.readFileSync(ZIP)) : null;

test('zip exists and every entry is under veto-extension/', () => {
  assert.ok(entries, stale('downloads/veto-extension.zip is missing'));
  assert.ok(entries.length > 0, stale('zip is empty'));
  for (const e of entries) assert.ok(e.name.startsWith(PREFIX), stale(`entry ${e.name} is outside ${PREFIX}`));
});

test('no lab files in the zip', () => {
  assert.ok(entries, stale('downloads/veto-extension.zip is missing'));
  for (const e of entries) {
    const segments = e.name.split('/');
    assert.ok(!segments.includes('lab') && !/(^|\/)lib\/lab\.js$/.test(e.name), stale(`lab file ${e.name} must not be in the download`));
  }
});

test('required files are in the zip', () => {
  assert.ok(entries, stale('downloads/veto-extension.zip is missing'));
  const names = new Set(entries.map((e) => e.name));
  for (const f of ['content.js', 'manifest.json', 'vendor/veto-core.js', 'vendor/veto-sensor.js']) {
    assert.ok(names.has(PREFIX + f), stale(`${f} is missing from the zip`));
  }
});

test('every zip entry matches the source under extension/, and no entry is unexplained', () => {
  assert.ok(entries, stale('downloads/veto-extension.zip is missing'));
  const seen = new Set();
  for (const e of entries) {
    assert.ok(!seen.has(e.name), stale(`duplicate entry ${e.name}`)); seen.add(e.name);
    const rel = e.name.slice(PREFIX.length);
    assert.ok(rel && !rel.split('/').some((s) => s === '' || s === '.' || s === '..' || s.startsWith('.')), stale(`entry ${e.name} has a hidden or unsafe path`));
    const src = path.join(EXT, ...rel.split('/'));
    // an entry with no source file under extension/ is unexplained: it is rejected, not skipped
    assert.ok(fs.existsSync(src) && fs.statSync(src).isFile(), stale(`entry ${e.name} has no source file extension/${rel}`));
    const srcBytes = fs.readFileSync(src);
    if (srcBytes.equals(e.data)) continue;
    assert.equal(rel, 'manifest.json', stale(`${rel} differs from extension/${rel}`));
    // The only transformation allowed on the Firefox package's manifest is none; any difference must be one the packer is known to make
    // (removing browser_specific_settings, which the Chrome package does). Everything else must be equal, key for key.
    const zipManifest = JSON.parse(e.data.toString('utf8'));
    const srcManifest = JSON.parse(srcBytes.toString('utf8'));
    const expected = JSON.parse(JSON.stringify(srcManifest));
    delete expected.browser_specific_settings;
    const got = JSON.parse(JSON.stringify(zipManifest));
    delete got.browser_specific_settings;
    assert.deepEqual(got, expected, stale('manifest.json differs from extension/manifest.json beyond the allowed transformation'));
  }
});

test('the zip manifest is the complete source manifest (permissions, CSP and content scripts included)', () => {
  assert.ok(entries, stale('downloads/veto-extension.zip is missing'));
  const e = entries.find((x) => x.name === PREFIX + 'manifest.json');
  assert.ok(e, stale('manifest.json is missing'));
  const zipManifest = JSON.parse(e.data.toString('utf8'));
  const srcManifest = JSON.parse(fs.readFileSync(path.join(EXT, 'manifest.json'), 'utf8'));
  assert.deepEqual(zipManifest, srcManifest, stale('the Firefox download must carry the full manifest, nothing added or removed'));
});
