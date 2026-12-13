# Store packaging (developer notes)

Not shipped in any package.

## Produce the packages
```
cd showcase/extension
node build.mjs && node verify.mjs && node pack.mjs
```
`pack.mjs` writes `extension/dist/` (add `dist/` to any publish ignore list). Deterministic: running it twice gives byte-identical zips (sha256 printed).

| File | For |
|---|---|
| `veto-firefox-<v>.zip` | Firefox Add-ons (desktop + Android). Manifest as in the source. |
| `veto-chrome-<v>.zip` | Chrome Web Store. Same files, manifest without `browser_specific_settings`. |
| `veto-source-<v>.zip` | AMO "source code" upload: extension, `core/`, tiny-model trainer + phrases, `BUILD.md`. |
| `firefox/`, `chrome/` | the two packages unpacked (for `web-ext lint`, Load unpacked). |

Left out of the store packages: `test/`, `build.mjs`, `verify.mjs`, `pack.mjs`, `BUILD.md`, `README.md`, `vendor/veto-guard.js` (nothing loads it), `icons/veto-mark.svg` (unreferenced). `PRIVACY.md` is kept (the options page links it).

## Lint
```
cd F:\tools\web-ext && npx web-ext lint -s F:\sideProjects\veto_audit\showcase\extension\dist\firefox
```
Result: 0 errors, 0 notices, 0 warnings (2026-12-13). Until then there were 6 `UNSAFE_VAR_ASSIGNMENT` (`innerHTML`) warnings in the sensor. `core/veto-sensor.js` (vendored byte for byte) now builds every node of its UI with `createElement`, `createTextNode` and `setAttribute` (helper `mk()`), so text from the page (button labels, prices, quotes, fine print) can only ever become text or an attribute value, never markup; there is no `innerHTML`, `DOMParser` or other HTML parser in it. `verify.mjs` fails the build if one comes back, and `test/sensor-hostile.test.mjs` renders the real sensor over pages full of `<img onerror>`, `"><svg onload>`, `javascript:` and similar payloads and checks the shadow root.

`gecko.strict_min_version` 140.0 and `gecko_android.strict_min_version` 142.0 are what web-ext asks for to support `data_collection_permissions`.

## Other
- Gecko id (permanent once on AMO): `veto-extension@samimshafayiucll.github.io`.
- Privacy policy URL for both stores: `https://samimshafayiucll.github.io/veto-231/privacy.html` (page is `showcase/privacy.html`; live only after the showcase is published).
- Real-Chrome check of `dist/chrome`: scratchpad `stores/e2e-chrome-dist.mjs`.
