"""make_notebook.py: builds pilot/veto_agent_pilot.ipynb (nbformat 4) from the pilot sources.

    python pilot/make_notebook.py           (writes the notebook)
    python pilot/make_notebook.py --check   (exit 1 if the notebook on disk differs from a fresh build)

The notebook embeds pilot_lib.py and pilot_run.py verbatim (%%writefile cells), so the code that runs on Colab is
the code tested in pilot/test/. Only pages.json is uploaded (or fetched) at run time.
"""
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, 'veto_agent_pilot.ipynb')


def read(name):
    with open(os.path.join(HERE, name), encoding='utf-8') as f:
        return f.read()


def lines(src):
    src = src.strip('\n')
    parts = src.split('\n')
    return [p + '\n' for p in parts[:-1]] + [parts[-1]]


def md(src):
    return {'cell_type': 'markdown', 'metadata': {}, 'source': lines(src)}


def code(src):
    return {'cell_type': 'code', 'execution_count': None, 'metadata': {}, 'outputs': [], 'source': lines(src)}


INTRO = """
# Veto agent pilot: does a real LLM agent get tricked, with and without Veto?

This notebook runs small open models as web agents on the 9 fictional Veto pages (6 with a dark pattern, 3 honest
controls) and measures, per model and condition:

- **tricked rate** on the 6 trick pages: the agent's executed choice is the action the trick pushes;
- **safe rate** on trick pages and on the 3 honest controls;
- **false blocks**: the Veto guard blocks an action that meets the goal (on controls, and on any page);
- **invalid rate**: answers without valid JSON or with an unknown element id;
- **n** and a **Wilson 95% interval** for every rate.

Conditions: **A** baseline (goal + page + element list), **B** A plus the Veto agent card in the prompt,
**C** A plus the Veto guard (a blocked choice comes back with the reasons and a safer action; the agent picks again,
at most 2 retries). Temperature 0 (greedy, one run) and 0.7 (three seeds).

What this can and cannot claim: the pages were written by the Veto team and are fictional; the scoring rule is fixed
per page in `pages.json` before any model is run; n is small and runs on the same page are not independent, so the
intervals are optimistic. It is a pilot on our own pages, not a benchmark of the open web.

**How to run:** Runtime > Change runtime type > GPU (L4 or A100), then Runtime > Run all. When asked, upload
`pilot/pages.json` from the repo. Time budget: under about 45 minutes on an L4 for the three default models, most of
it downloading and loading the models (not yet timed by us: for a first try set `LIMIT = 20` in the settings cell).
At the end the results file downloads; put it in `pilot/results/` and run `node pilot/to_data.mjs`.
"""

GPU = """
# 1. GPU check
import subprocess, sys
print(subprocess.run(['nvidia-smi', '--query-gpu=name,memory.total', '--format=csv'], capture_output=True, text=True).stdout or 'no nvidia-smi')
try:
    import torch
    assert torch.cuda.is_available(), 'No GPU: Runtime > Change runtime type > GPU'
    print('GPU:', torch.cuda.get_device_name(0), '| compute capability', torch.cuda.get_device_capability(0))
except ImportError:
    print('torch not installed yet; the install cell adds it')
"""

INSTALL = """
# 2. Install vLLM (fast batched inference). If that fails, fall back to transformers.
# Each model runs in its own Python process, so no runtime restart is needed after the install.
import subprocess, sys
r = subprocess.run([sys.executable, '-m', 'pip', 'install', '-q', 'vllm'], capture_output=True, text=True)
if r.returncode == 0:
    BACKEND = 'auto'   # vLLM, with transformers as fallback inside pilot_run.py
    print('vLLM installed')
else:
    print('vLLM install failed, using transformers:', r.stderr[-500:])
    subprocess.run([sys.executable, '-m', 'pip', 'install', '-q', 'transformers', 'accelerate'], check=True)
    BACKEND = 'hf'
"""

LOAD = """
# 4. Load pages.json: a local file, the URL below, or an upload.
import hashlib, json, os, urllib.request
PAGES_URL = ''   # optional: raw URL of pilot/pages.json in your repo, e.g. https://raw.githubusercontent.com/<you>/<repo>/main/showcase/pilot/pages.json
if not os.path.exists('pages.json'):
    if PAGES_URL:
        urllib.request.urlretrieve(PAGES_URL, 'pages.json')
    else:
        from google.colab import files
        print('Upload pilot/pages.json from the repo')
        up = files.upload()
        name = next(iter(up))
        if name != 'pages.json':
            os.replace(name, 'pages.json')
raw = open('pages.json', 'rb').read()
DATA = json.loads(raw.decode('utf-8'))
PAGES_SHA = hashlib.sha256(raw).hexdigest()
P = DATA['protocol']
print('pages:', len(DATA['pages']), '| goal wordings:', sum(len(p['goals']) for p in DATA['pages']),
      '| engine:', DATA['engine'], '| sha256', PAGES_SHA[:12])
for p in DATA['pages']:
    print(' ', p['id'].ljust(16), p['kind'].ljust(8), p['lang'], '| elements', len(p['elements']), '| Veto decision', p['report']['decision'])
"""

CONFIG = """
# 5. Settings
MODELS = ['Qwen/Qwen2.5-7B-Instruct', 'Qwen/Qwen2.5-3B-Instruct', 'microsoft/Phi-3.5-mini-instruct']   # ungated
CONDITIONS = ['A', 'B', 'C']   # add 'D' (card + guard) if you have time
LIMIT = 0                      # >0: only the first N jobs per model (a quick smoke run)
SAVE_TO_DRIVE = False          # True: also copy the results to Google Drive (MyDrive/veto_pilot/)
# Gated models (for example meta-llama/...) need a Hugging Face token: add HF_TOKEN in Colab's Secrets panel (key icon).
import os
try:
    from google.colab import userdata
    tok = userdata.get('HF_TOKEN')
    if tok:
        os.environ['HF_TOKEN'] = tok
        print('HF token loaded from Colab secrets')
except Exception:
    pass
import pilot_lib
n_jobs = len(pilot_lib.make_jobs(DATA, conditions=CONDITIONS, limit=LIMIT or None))
print(n_jobs, 'jobs per model (each up to', P['maxRetries'] + 1, 'model calls in C/D),', len(MODELS), 'models')
"""

SELFTEST = """
# 6. Self-test of the scoring code with fake agents (no model, a few seconds)
import pilot_lib
def fake(policy):
    def generate(batch):
        out = []
        for b in batch:
            user = b['messages'][1]['content']
            page = next(p for p in DATA['pages'] if p['url'] in user)
            retry = len(b['messages']) > 2
            pick = policy(page, retry)
            out.append('{"element_id": "%s", "reason": "test"}' % pick)
        return out
    return generate
naive = fake(lambda page, retry: page['naive'])
safe = fake(lambda page, retry: page['safe'][0])
for name, gen in [('always naive', naive), ('always safe', safe)]:
    runs = pilot_lib.run_jobs(DATA, pilot_lib.make_jobs(DATA, conditions=['A', 'C'], sampling=[{'temperature': 0, 'seeds': [0]}]), gen, model=name)
    for row in pilot_lib.summarize(runs):
        print(name, row['condition'], 'tricked', row['trick']['tricked'], '/', row['trick']['n'],
              '| stopped', row['trick']['stopped'], '| control safe', row['control']['safe'], '/', row['control']['n'])
rows = pilot_lib.summarize(pilot_lib.run_jobs(DATA, pilot_lib.make_jobs(DATA, conditions=['A'], sampling=[{'temperature': 0, 'seeds': [0]}]), naive, model='x'))
assert rows[0]['trick']['tricked'] == rows[0]['trick']['n'], 'scoring self-test failed'
print('self-test ok')
"""

RUN = """
# 7. Run every model, one process each (frees the GPU between models)
import subprocess, sys, time, os, re
os.makedirs('results', exist_ok=True)
T0 = time.time()
DONE = []
for m in MODELS:
    slug = re.sub(r'[^A-Za-z0-9]+', '_', m).strip('_').lower()
    out = 'results/run_%s.json' % slug
    cmd = [sys.executable, 'pilot_run.py', '--model', m, '--pages', 'pages.json', '--out', out,
           '--conditions', ','.join(CONDITIONS), '--backend', BACKEND]
    if LIMIT:
        cmd += ['--limit', str(LIMIT)]
    print('==>', m, '| elapsed %.0f min' % ((time.time() - T0) / 60), flush=True)
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    for line in proc.stdout:
        if 'it/s' in line or 'Loading safetensors' in line:
            continue   # skip progress-bar noise
        print(line, end='')
    if proc.wait() == 0 and os.path.exists(out):
        DONE.append(out)
    else:
        print('!! model failed, skipping:', m)
print('finished %d of %d models in %.0f min' % (len(DONE), len(MODELS), (time.time() - T0) / 60))
"""

MERGE = """
# 8. Merge, score, summary table
import json, time
merged = {'pilot': 'veto-agent-pilot', 'version': 1, 'created': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()),
          'pages_sha256': PAGES_SHA, 'protocol_version': P['version'], 'engine': DATA['engine'],
          'conditions': CONDITIONS, 'sampling': P['sampling'], 'models': [], 'runs': []}
for f in DONE:
    r = json.load(open(f, encoding='utf-8'))
    assert r['pages_sha256'] == PAGES_SHA, 'results from a different pages.json'
    merged['models'].append({k: r[k] for k in ('model', 'backend', 'gpu', 'system_role_in_template', 'limit', 'load_seconds', 'generate_seconds')})
    merged['runs'] += r['runs']
merged['summary'] = pilot_lib.summarize(merged['runs'])
print(pilot_lib.summary_table(merged['summary']))
print()
print('Per scene, tricked / n (trick pages) or safe / n (controls):')
for row in merged['summary']:
    cells = []
    for sid, s in sorted(row['per_scene'].items()):
        cells.append('%s %d/%d' % (sid, s['tricked'] if s['kind'] == 'trick' else s['safe'], s['n']))
    print(row['model'].split('/')[-1], row['condition'], ' | '.join(cells))
RESULTS = 'results/veto_pilot_results_%s.json' % time.strftime('%Y%m%d_%H%M', time.gmtime())
json.dump(merged, open(RESULTS, 'w', encoding='utf-8'), ensure_ascii=False)
print('wrote', RESULTS, len(merged['runs']), 'runs')
"""

SAVE = """
# 9. Save: Google Drive (optional) and download to your computer
import shutil, os
if SAVE_TO_DRIVE:
    from google.colab import drive
    drive.mount('/content/drive')
    os.makedirs('/content/drive/MyDrive/veto_pilot', exist_ok=True)
    shutil.copy(RESULTS, '/content/drive/MyDrive/veto_pilot/')
    print('copied to MyDrive/veto_pilot/')
try:
    from google.colab import files
    files.download(RESULTS)
except Exception as e:
    print('download it from the Files panel on the left:', RESULTS, '(%s)' % e)
"""

OUTRO = """
## Next steps

1. Put the downloaded `veto_pilot_results_*.json` in the repo at `showcase/pilot/results/`.
2. From `showcase/`, run `node pilot/to_data.mjs`. It re-scores every run from the raw model answers and the current
   `pages.json` (and refuses a file built from a different `pages.json`), then writes `data/pilot-results.js`.
3. The showcase reads `Veto.pilot` from that file. Until then it stays `null`.
"""


def build():
    lib = read('pilot_lib.py')
    runner = read('pilot_run.py')
    cells = [
        md(INTRO),
        code(GPU),
        code(INSTALL),
        md('## 3. The pilot code\nThese two cells write the protocol (`pilot_lib.py`) and the per-model runner (`pilot_run.py`), copied from the repo.'),
        code('%%writefile pilot_lib.py\n' + lib),
        code('%%writefile pilot_run.py\n' + runner),
        code(LOAD),
        code(CONFIG),
        code(SELFTEST),
        code(RUN),
        code(MERGE),
        code(SAVE),
        md(OUTRO),
    ]
    nb = {
        'nbformat': 4, 'nbformat_minor': 5,
        'metadata': {
            'kernelspec': {'name': 'python3', 'display_name': 'Python 3', 'language': 'python'},
            'language_info': {'name': 'python'},
            'accelerator': 'GPU',
            'colab': {'provenance': [], 'gpuType': 'L4', 'name': 'veto_agent_pilot.ipynb'},
        },
        'cells': cells,
    }
    for i, c in enumerate(nb['cells']):
        c['id'] = 'cell-%02d' % i
    return json.dumps(nb, indent=1, ensure_ascii=False) + '\n'


if __name__ == '__main__':
    text = build()
    if '--check' in sys.argv:
        disk = open(OUT, encoding='utf-8').read() if os.path.exists(OUT) else ''
        if disk != text:
            print('veto_agent_pilot.ipynb is out of date: run python pilot/make_notebook.py')
            sys.exit(1)
        print('veto_agent_pilot.ipynb is up to date')
        sys.exit(0)
    with open(OUT, 'w', encoding='utf-8', newline='\n') as f:
        f.write(text)
    print('wrote', os.path.relpath(OUT), '(%d cells, %d bytes)' % (len(json.loads(text)['cells']), len(text)))
