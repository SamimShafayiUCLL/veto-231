# vendor/ocr: on-device text recognition for the Screenshot check (#lens)

Third-party files, copied unchanged from the npm packages below. Nothing here is loaded until someone uses the
Screenshot check; then everything loads from this folder (no CDN, no other host). The image never leaves the device.

| File | From package | Version | Licence |
|---|---|---|---|
| `tesseract.min.js` (main thread, about 63 KB) | `tesseract.js` (`dist/`) | 7.0.0 | Apache-2.0 (`LICENSE-tesseract.js.md`); bundled parts listed in `tesseract.min.js.LICENSE.txt` (regenerator-runtime, MIT) |
| `worker.min.js` (web worker, about 111 KB) | `tesseract.js` (`dist/`) | 7.0.0 | Apache-2.0; bundled parts in `worker.min.js.LICENSE.txt` (buffer, ieee754, regenerator-runtime, zlib.js: MIT / BSD-3-Clause) |
| `tesseract-core-simd-lstm.js` + `.wasm` (about 2.9 MB) | `tesseract.js-core` | 7.0.0 | Apache-2.0 (`LICENSE-tesseract.js-core.txt`); Tesseract OCR engine, Apache-2.0 |
| `tesseract-core-lstm.js` + `.wasm` (about 2.9 MB; for browsers without WebAssembly SIMD) | `tesseract.js-core` | 7.0.0 | Apache-2.0 |
| `lang/eng.traineddata` (2.9 MB) | `@tesseract.js-data/eng`, folder `4.0.0_best_int` | 1.0.0 | package MIT; model data from tesseract-ocr/tessdata, Apache-2.0 |
| `lang/nld.traineddata` (3.0 MB) | `@tesseract.js-data/nld`, folder `4.0.0_best_int` | 1.0.0 | package MIT; model data Apache-2.0 |
| `lang/fra.traineddata` (0.7 MB) | `@tesseract.js-data/fra`, folder `4.0.0_best_int` | 1.0.0 | package MIT; model data Apache-2.0 |

`4.0.0_best_int` is the integer-quantised LSTM-only model set that tesseract.js itself uses by default for its
LSTM-only mode (the "fast" choice; the `4.0.0` folder adds the much larger legacy-engine data, which we do not need).

How we got them: `npm pack tesseract.js@7.0.0 tesseract.js-core@7.0.0 @tesseract.js-data/eng@1.0.0
@tesseract.js-data/nld@1.0.0 @tesseract.js-data/fra@1.0.0` into an empty folder, `tar -xzf`, copy the files above.
No `npm install`, no package scripts run. The `.js` files still end with a `sourceMappingURL` comment; the `.map`
files are not shipped (browsers only ask for them with developer tools open).

## Two deliberate details

- **Language files are gzip data without a `.gz` extension.** The packages ship `eng.traineddata.gz`. We renamed
  them to `eng.traineddata` and set `gzip: false`: the worker checks the gzip magic bytes and unpacks them itself.
  Some static hosts and browser setups treat `.gz` downloads specially (we saw a test browser answer every `.gz`
  request with an empty 204), and others add `Content-Encoding: gzip`; without the extension every host serves the
  bytes as they are.
- **The worker is a real file, not a blob** (`workerBlobURL: false`). The core script then finds its `.wasm` next to
  `worker.min.js`, and the worker's own requests stay inside this folder.

## Configuration used by `app/lens.js`

```js
Tesseract.createWorker('nld+eng', 1 /* LSTM only */, {
  workerPath: 'vendor/ocr/worker.min.js',
  corePath:   'vendor/ocr/tesseract-core-simd-lstm.js',   // or tesseract-core-lstm.js without SIMD
  langPath:   'vendor/ocr/lang',
  workerBlobURL: false, cacheMethod: 'none' /* nothing in IndexedDB */, gzip: false
});
```

Paths are resolved against the location of `app/lens.js`. The worker needs the page served over http(s): browsers
do not start workers from `file://`, so the Screenshot check says so when the showcase is opened from disk.
