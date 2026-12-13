# Building the Veto extension from source

No minifier, no bundler, no transpiler, no npm packages. Every script in the package is plain JavaScript that
is either written by hand or copied unchanged from `core/`. The only machine-generated file is
`vendor/veto-tiny-weights.js` (the weights of a small text classifier); its inputs and trainer are in `model/`
and are included here.

Node version used: v24.19.0 (any Node 20+ should work; only Node built-ins are used).

Layout of this archive: `extension/` (the add-on), `core/` (shared engine, copied into `extension/vendor/`),
`model/` (trainer, training phrases and their sources for the tiny classifier).

## Reproduce the package

```
cd extension
node build.mjs      # copies ../core/*.js into vendor/ unchanged, writes vendor/SOURCES.json (SHA-256 of each copy), draws the PNG icons
node pack.mjs       # writes dist/veto-firefox-<version>.zip, dist/veto-chrome-<version>.zip, dist/veto-source-<version>.zip
```

`dist/veto-firefox-<version>.zip` is the package uploaded to Firefox Add-ons. `node pack.mjs` is deterministic
(sorted files, fixed timestamps), so the same sources give a byte-identical zip.

## Reproduce the tiny-classifier weights (optional)

`core/veto-tiny-weights.js` is generated from the labelled phrases in `model/corpus-src/*.txt`:

```
node model/build-corpus.mjs               # corpus-src/*.txt -> model/corpus.jsonl
node model/train.mjs --date=2026-12-10    # corpus.jsonl -> core/veto-tiny-weights.js (+ model/metrics.json)
```

Training is seeded and deterministic and takes about 15 seconds. It overwrites `core/veto-tiny-weights.js`
with a byte-identical file; run `node build.mjs` in `extension/` afterwards to copy it into `vendor/`.

## Check the result

```
node verify.mjs     # manifest, permissions, no network APIs, vendor copies identical to core/, icons, strings
```
