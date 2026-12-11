# vendor/llm

Third-party files for the optional AI explainer page (`ai.html`). Loaded only by that page, and only after the
user taps "Download model". The main showcase (`index.html`) never loads them.

| File | From | Version | Licence | SHA-256 |
|---|---|---|---|---|
| `transformers.min.js` | npm `@huggingface/transformers`, `dist/transformers.min.js` (ES module, bundles onnxruntime-web's JS) | 4.3.2 | Apache-2.0 (`LICENSE-transformers.txt`) | `8b5a3171f8876bab2b1820a7d65eb87628e3d30bb5ea85b9dd398e76eb34decb` |
| `ort-wasm-simd-threaded.asyncify.mjs` | npm `onnxruntime-web`, `dist/` | 1.31.0-dev.20260914-8d85527a0 (the exact version Transformers.js 4.3.2 depends on) | MIT (`LICENSE-onnxruntime-web.txt`) | `0966b6105cd936744498aa60df7a22cbd47af3374dbc64a9ab561c08a71e3611` |
| `ort-wasm-simd-threaded.asyncify.wasm` | same | same | MIT | `49871f5a4409519797e127440868a6d1923339d9185907f301a5b2a1d90af082` |

Fetched with `npm pack` on 2026-12-10 into an empty scratch folder; only the files above were copied. No install
scripts ran. `ai-page.js` sets `env.backends.onnx.wasm.wasmPaths` to this folder, so the WebAssembly runtime comes
from here and not from a CDN. The only remote files the page loads are the model weights and tokenizer from
huggingface.co (and the Hugging Face storage hosts it redirects to), after an explicit tap. The browser keeps them
in its Cache Storage (`transformers-cache`) for offline reuse; the page has a button to remove them.

Not vendored: the plain `ort-wasm-simd-threaded.wasm` (14 MB) that Transformers.js would pick for Safari below 26
without WebGPU. The asyncify build is used everywhere instead.

Model weights are not stored in this repository. Sizes as listed by the Hugging Face API on 2026-12-10:

| Model | Licence | Files used | Size |
|---|---|---|---|
| `onnx-community/Qwen2.5-0.5B-Instruct` (default) | Apache-2.0 (upstream `Qwen/Qwen2.5-0.5B-Instruct`) | `onnx/model_q4f16.onnx` (WebGPU) or `onnx/model_quantized.onnx` (processor), `tokenizer.json`, configs | 483.0 MB or 512.1 MB, plus 7.0 MB tokenizer |
| `onnx-community/SmolLM2-135M-Instruct-ONNX` (small, English only) | Apache-2.0 (upstream `HuggingFaceTB/SmolLM2-135M-Instruct`) | `onnx/model_q4f16.onnx` or `onnx/model_quantized.onnx`, `tokenizer.json`, configs | 117.3 MB or 135.7 MB, plus 3.5 MB tokenizer |
