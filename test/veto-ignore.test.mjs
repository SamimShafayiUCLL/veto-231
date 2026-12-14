// The showcase's own controls and Veto's own output must carry data-veto-ignore, so the browser extension does not flag them
// (a ticked "Veto on" switch is "an extra already ticked"; the "What Veto saw" text is Veto's own words).
// Static check, no browser: each marker below must still be present in its source file. Browser check: examples-dom.test.mjs.
// Run: node --test test/veto-ignore.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const IGN = /data-veto-ignore|'data-veto-ignore'/;

// file -> markers that identify the container's opening tag (the tag text up to its closing ">" or "[" must carry the attribute)
const MUST = {
  'app/app.js': ["panel.className = 'set-panel'"],
  'app/playground.js': ['class="pg-controls"', 'class="pg-cap"', 'class="pg-jump"', 'class="pg-side"'],
  'app/lens.js': ['class="ln-lang"', 'class="ln-sum"', 'class="ln-capt"', 'class="ln-side"', 'class="ln-ov"', 'class="ln-badges"'],
  'app/messages.js': ['class="mc-langrow"', 'id="mc-res"', 'id="mc-live"'],
  'app/scan.js': ['class="vs-opts"', 'id="vs-out"', 'id="vs-status"'],
  'app/agent.js': ["class: 'choice ag-scenes'", "class: 'ag-right'", "class: 'sec ag-score'", "class: 'ag-card'"],
  'app/watch.js': ['class="row wt-modes"', 'id="wt-live"', 'id="wt-res"', 'id="wt-dbox"', 'id="wt-proof"'],
  'app/learn.js': ['class="ln-picker"', 'class="ln-classwrap"', 'class="ln-pins"', 'class="ln-side"', 'class="choice ln-viewseg"'],
  'app/lab.js': ['class="row lab-run"', 'class="lab-md"', 'class="lab-heads"', 'class="lab-scene-sum"', 'class="lab-fold"', 'class="lab-bare"', 'class="lab-real"',
    'class="lab-pages"', 'class="lab-agent"', 'class="lab-pilot"', 'class="lab-frontier"', 'class="lab-msg"', 'class="lab-ocr"', 'class="lab-label"', 'class="lab-model"'],
  'app/ai.js': ['class="ai-ctl"', 'class="ai-try-out"'],
  'ai.html': ['class="sec ap-grid"'],
  'app/how.js': ['id="hw-bench-out"', 'class="hw-bench-ctl"', '<p data-veto-ignore><button type="button" class="btn secondary small" id="hw-forget">'],
  'app/home.js': ['class="choice hm-xtoggle"', 'id="hm-v-sms"', 'id="hm-v-cookie"', 'id="hm-v-agent"'],
  'app/pitch.js': ['class="pt-verdict"', 'class="pt-finds"', 'class="pt-gap"', 'class="pt-ask"', 'class="pt-rules"', 'class="pt-tools"', 'class="pt-notes"', 'class="pt-agent"']
};

for (const [file, markers] of Object.entries(MUST)) {
  test(file + ': Veto\'s own controls and output carry data-veto-ignore', () => {
    const src = read(file);
    for (const m of markers) {
      const at = src.indexOf(m);
      assert.ok(at >= 0, 'marker not found (renamed?): ' + m);
      if (m.startsWith('<p data-veto-ignore>')) continue; // marker is the attribute itself
      // the tag runs from the last "<" or "h(" before the marker to the next ">" or "}" (the attributes of an h() call)
      const open = Math.max(src.lastIndexOf('<', at), src.lastIndexOf('h(', at));
      const head = m.startsWith('class: ') ? src.slice(at, src.indexOf('}', at)) : src.slice(open, src.indexOf('>', at));
      assert.ok(IGN.test(head), file + ': ' + m + ' lost data-veto-ignore: ' + head.slice(0, 120));
    }
  });
}

test('the settings panel and the scene picker are marked', () => {
  assert.match(read('app/app.js'), /panel\.setAttribute\('data-veto-ignore'/);
  assert.match(read('app/playground.js'), /class="pg-controls"[^>]*data-veto-ignore/); // holds the picker, Veto on, language, screen, under 16
});

test('teaching illustrations keep data-veto-example', () => {
  for (const f of ['app/home.js', 'app/agent.js', 'app/scan.js', 'app/messages.js', 'app/ai.js']) assert.match(read(f), /data-veto-example/, f);
});
