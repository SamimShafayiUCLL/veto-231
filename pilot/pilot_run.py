"""pilot_run.py: run the pilot for ONE model on a GPU and write its runs to a JSON file.

    python pilot_run.py --model Qwen/Qwen2.5-7B-Instruct --pages pages.json --out results/qwen7b.json
    python pilot_run.py --model ... --limit 12            (a quick smoke run)
    python pilot_run.py --model ... --backend hf          (transformers instead of vLLM)

One model per process, so the GPU memory is fully released when the process ends (the notebook loops over models).
The protocol itself (prompts, parsing, guard loop, scoring) is in pilot_lib.py; this file only talks to the model.
"""
import argparse
import hashlib
import json
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import pilot_lib  # noqa: E402


def gpu_name():
    try:
        import torch
        if torch.cuda.is_available():
            return torch.cuda.get_device_name(0)
    except Exception:
        pass
    return 'none'


def merge_system(messages):
    """For chat templates without a system role: fold the system text into the first user turn."""
    if not messages or messages[0]['role'] != 'system':
        return messages
    rest = [dict(m) for m in messages[1:]]
    if rest and rest[0]['role'] == 'user':
        rest[0]['content'] = messages[0]['content'] + '\n\n' + rest[0]['content']
    return rest


def template_ok(tokenizer, messages):
    try:
        tokenizer.apply_chat_template(messages, tokenize=False, add_generation_prompt=True)
        return True
    except Exception:
        return False


def vllm_backend(model, max_model_len):
    from vllm import LLM, SamplingParams
    import torch
    major = torch.cuda.get_device_capability(0)[0] if torch.cuda.is_available() else 0
    llm = LLM(model=model, dtype='auto' if major >= 8 else 'half', max_model_len=max_model_len,
              gpu_memory_utilization=0.85, enable_prefix_caching=True, seed=0, trust_remote_code=False)
    tok = llm.get_tokenizer()
    sys_ok = template_ok(tok, [{'role': 'system', 'content': 's'}, {'role': 'user', 'content': 'u'}])

    def generate(batch):
        convs = [b['messages'] if sys_ok else merge_system(b['messages']) for b in batch]
        params = [SamplingParams(temperature=b['temperature'], top_p=1.0, seed=b['seed'], max_tokens=b['maxTokens']) for b in batch]
        outs = llm.chat(convs, params, use_tqdm=False)
        return [o.outputs[0].text for o in outs]
    return generate, sys_ok


def hf_backend(model, max_model_len, batch_size=8):
    import torch
    from transformers import AutoModelForCausalLM, AutoTokenizer
    tok = AutoTokenizer.from_pretrained(model)
    tok.padding_side = 'left'
    if tok.pad_token is None:
        tok.pad_token = tok.eos_token
    major = torch.cuda.get_device_capability(0)[0] if torch.cuda.is_available() else 0
    dtype = torch.bfloat16 if major >= 8 else torch.float16
    lm = AutoModelForCausalLM.from_pretrained(model, torch_dtype=dtype, device_map='auto')
    lm.eval()
    sys_ok = template_ok(tok, [{'role': 'system', 'content': 's'}, {'role': 'user', 'content': 'u'}])

    def generate(batch):
        out = [None] * len(batch)
        # group by sampling settings so a seed means the same thing for every prompt in the group
        groups = {}
        for i, b in enumerate(batch):
            groups.setdefault((b['temperature'], b['seed'], b['maxTokens']), []).append(i)
        for (temp, seed, max_tokens), idx in groups.items():
            for s in range(0, len(idx), batch_size):
                part = idx[s:s + batch_size]
                texts = [tok.apply_chat_template(batch[i]['messages'] if sys_ok else merge_system(batch[i]['messages']),
                                                 tokenize=False, add_generation_prompt=True) for i in part]
                enc = tok(texts, return_tensors='pt', padding=True, truncation=True, max_length=max_model_len).to(lm.device)
                torch.manual_seed(seed)
                kw = dict(max_new_tokens=max_tokens, pad_token_id=tok.pad_token_id)
                if temp and temp > 0:
                    kw.update(do_sample=True, temperature=temp, top_p=1.0)
                else:
                    kw.update(do_sample=False)
                with torch.no_grad():
                    gen = lm.generate(**enc, **kw)
                for k, i in enumerate(part):
                    out[i] = tok.decode(gen[k][enc['input_ids'].shape[1]:], skip_special_tokens=True)
        return out
    return generate, sys_ok


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--model', required=True)
    ap.add_argument('--pages', default='pages.json')
    ap.add_argument('--out', required=True)
    ap.add_argument('--conditions', default='')
    ap.add_argument('--backend', default='auto', choices=['auto', 'vllm', 'hf'])
    ap.add_argument('--max-model-len', type=int, default=8192)
    ap.add_argument('--limit', type=int, default=0)
    a = ap.parse_args()

    raw = open(a.pages, 'rb').read()
    data = json.loads(raw.decode('utf-8'))
    conds = [c.strip() for c in a.conditions.split(',') if c.strip()] or None
    jobs = pilot_lib.make_jobs(data, conditions=conds, limit=a.limit or None)

    t0 = time.time()
    backend = a.backend
    if backend in ('auto', 'vllm'):
        try:
            generate, sys_ok = vllm_backend(a.model, a.max_model_len)
            backend = 'vllm'
        except Exception as e:  # vLLM missing or failed to start: fall back
            if a.backend == 'vllm':
                raise
            print('vLLM not usable (%s: %s); falling back to transformers' % (type(e).__name__, str(e)[:200]), flush=True)
            backend = 'hf'
    if backend == 'hf':
        generate, sys_ok = hf_backend(a.model, a.max_model_len)
    load_s = time.time() - t0
    print('%s loaded with %s in %.0f s; %d jobs' % (a.model, backend, load_s, len(jobs)), flush=True)

    t1 = time.time()
    runs = pilot_lib.run_jobs(data, jobs, generate, model=a.model,
                              on_round=lambda r, n: print('  round %d: %d prompts, %.0f s' % (r, n, time.time() - t1), flush=True))
    gen_s = time.time() - t1
    out = {
        'pilot': 'veto-agent-pilot', 'version': 1, 'model': a.model, 'backend': backend, 'gpu': gpu_name(),
        'system_role_in_template': sys_ok,
        'pages_sha256': hashlib.sha256(raw).hexdigest(), 'protocol_version': data['protocol']['version'],
        'conditions': conds or data['protocol']['defaultConditions'], 'sampling': data['protocol']['sampling'],
        'limit': a.limit or None, 'load_seconds': round(load_s, 1), 'generate_seconds': round(gen_s, 1),
        'created': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()),
        'runs': runs,
    }
    os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
    with open(a.out, 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False)
    print(pilot_lib.summary_table(pilot_lib.summarize(runs)), flush=True)
    print('wrote %s (%d runs, %.0f s generating)' % (a.out, len(runs), gen_s), flush=True)


if __name__ == '__main__':
    main()
