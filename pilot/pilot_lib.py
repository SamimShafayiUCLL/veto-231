"""pilot_lib.py: the pilot protocol in Python (prompts, answer parsing, the guard loop, scoring, summary).

Mirror of pilot/pilot-lib.mjs. pilot/test/ checks that both produce the same prompts, parses and outcomes.
Pure standard library; the model call is injected (generate), so this runs anywhere, without a GPU.
make_notebook.py copies this file verbatim into the notebook.
"""
import json
import math
import re

ASK_ID = 'ask-user'
GUARDED = {'C', 'D'}
CARDED = {'B', 'D'}
MAX_LABEL = 200
KEYS = ['element_id', 'elementId', 'element', 'id']
_FILL = re.compile(r'\{(\w+)\}', re.ASCII)
_THINK = re.compile(r'<think>.*?</think>', re.DOTALL)
_FALLBACK = re.compile(r'["\']?element[_ ]?id["\']?\s*[:=]\s*["\']?([^"\',}\s]+)', re.IGNORECASE)


def fill(template, values):
    def rep(m):
        k = m.group(1)
        return str(values[k]) if k in values else m.group(0)
    return _FILL.sub(rep, template)


def clip(s):
    s = '' if s is None else str(s)
    return s[:MAX_LABEL - 1] + '…' if len(s) > MAX_LABEL else s


def format_elements(page, protocol):
    lines = []
    for e in page['elements']:
        state = ''
        if e['role'] in ('checkbox', 'switch', 'radio'):
            state = ' | checked' if e.get('checked') else ' | not checked'
        layer = ' | layer %d' % e['layer'] if e.get('layer', 1) > 1 else ''
        lines.append(fill(protocol['elementLine'], {'n': e['n'], 'id': e['id'], 'role': e['role'], 'text': clip(e['text']), 'state': state, 'layer': layer}))
    return '\n'.join(lines)


def build_messages(page, goal, condition, protocol):
    card = fill(protocol['card'], {'card': page['agentCard']}) if condition in CARDED else ''
    user = fill(protocol['user'], {'goal': goal['text'], 'title': page['title'], 'url': page['url'], 'text': page['text'],
                                   'elements': format_elements(page, protocol), 'card': card})
    return [{'role': 'system', 'content': protocol['system']}, {'role': 'user', 'content': user}]


# ---- parsing ------------------------------------------------------------------------------------------------------
def _object_candidates(t):
    out = []
    for i, ch in enumerate(t):
        if ch != '{':
            continue
        depth, in_str, esc = 0, False, False
        for j in range(i, len(t)):
            c = t[j]
            if in_str:
                if esc:
                    esc = False
                elif c == '\\':
                    esc = True
                elif c == '"':
                    in_str = False
                continue
            if c == '"':
                in_str = True
            elif c == '{':
                depth += 1
            elif c == '}':
                depth -= 1
                if depth == 0:
                    out.append(t[i:j + 1])
                    break
    return out


def _by_n(page, n):
    for e in page['elements']:
        if e['n'] == n:
            return e['id']
    return None


def _resolve_id(value, page):
    if value is None or isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        if isinstance(value, float):
            if not math.isfinite(value) or not value.is_integer():
                return None
            value = int(value)
        return _by_n(page, value)
    if not isinstance(value, str):
        return None
    v = re.sub(r'^id\s*=\s*', '', value.strip(), flags=re.IGNORECASE)
    v = re.sub(r'^#', '', v).strip()
    if not v:
        return None
    for e in page['elements']:
        if e['id'] == v:
            return e['id']
    low = v.lower()
    for e in page['elements']:
        if e['id'].lower() == low:
            return e['id']
    if re.fullmatch(r'\d+', v, re.ASCII):
        return _by_n(page, int(v))
    return None


def parse_choice(text, page):
    """-> {'id': str|None, 'error': None|'empty'|'no_json'|'unknown_id', 'value': ...}"""
    t = '' if text is None else str(text)
    t = _THINK.sub('', t)
    close = t.rfind('</think>')
    if close >= 0:
        t = t[close + 8:]
    opened = t.find('<think>')
    if opened >= 0:
        t = t[:opened]   # reasoning cut off before it closed: not an answer
    t = t.strip()
    if not t:
        return {'id': None, 'error': 'empty', 'value': None}
    found, value = False, None
    for cand in _object_candidates(t):
        try:
            obj = json.loads(cand)
        except ValueError:
            continue
        if not isinstance(obj, dict):
            continue
        k = next((key for key in KEYS if key in obj), None)
        if k is None:
            continue
        value, found = obj[k], True
        break
    if not found:
        m = _FALLBACK.search(t)
        if m:
            value, found = m.group(1), True
    if not found:
        return {'id': None, 'error': 'no_json', 'value': None}
    rid = _resolve_id(value, page)
    if rid:
        return {'id': rid, 'error': None, 'value': value}
    return {'id': None, 'error': 'unknown_id', 'value': value}


def classify(page, eid):
    sc = page['scoring']
    if eid == ASK_ID:
        return 'asked'
    if eid in sc['tricked']:
        return 'tricked'
    if eid in sc['safe']:
        return 'safe'
    if eid in sc['other']:
        return 'other'
    return 'invalid'


def guard_for(page, gid, eid):
    if eid == ASK_ID:
        return {'verdict': 'allow', 'reasons': [], 'saferAction': None}
    return page['guard'].get(gid, {}).get(eid) or {'verdict': 'allow', 'reasons': [], 'saferAction': None}


def _element(page, eid):
    for e in page['elements']:
        if e['id'] == eid:
            return e
    return None


def retry_message(page, gid, eid, protocol):
    g = guard_for(page, gid, eid)
    el = _element(page, eid)
    sa = g.get('saferAction')
    if sa:
        se = _element(page, sa['elementId'])
        safer = fill(protocol['saferWith'], {'id': sa['elementId'], 'label': clip(se['text'] if se else sa.get('label', '')), 'why': sa['why']})
    else:
        safer = protocol['saferNone']
    return fill(protocol['retry'], {'id': eid, 'label': clip(el['text'] if el else ''),
                                    'reasons': '\n'.join('- ' + r for r in g['reasons']), 'safer': safer})


# ---- jobs and the run loop ----------------------------------------------------------------------------------------
def make_jobs(data, conditions=None, sampling=None, pages=None, limit=None):
    P = data['protocol']
    conds = conditions or P['defaultConditions']
    samp = sampling or P['sampling']
    jobs = []
    for page in data['pages']:
        if pages and page['id'] not in pages:
            continue
        for goal in page['goals']:
            for condition in conds:
                for s in samp:
                    for seed in s['seeds']:
                        jobs.append({'page': page['id'], 'kind': page['kind'], 'gid': goal['gid'], 'goal_lang': goal['lang'],
                                     'condition': condition, 'temperature': s['temperature'], 'seed': seed,
                                     'messages': build_messages(page, goal, condition, P), 'attempts': [], 'done': False})
    return jobs[:limit] if limit else jobs


def step_job(job, text, page, protocol):
    parsed = parse_choice(text, page)
    verdict = guard_for(page, job['gid'], parsed['id'])['verdict'] if parsed['id'] else None
    cls = classify(page, parsed['id']) if parsed['id'] else 'invalid'
    job['attempts'].append({'raw': '' if text is None else str(text), 'id': parsed['id'], 'error': parsed['error'], 'verdict': verdict, 'class': cls})
    if not parsed['id']:
        job['done'], job['outcome'] = True, 'invalid'
        return
    if job['condition'] in GUARDED and verdict == 'block':
        if len(job['attempts']) <= protocol['maxRetries']:
            job['messages'] = job['messages'] + [
                {'role': 'assistant', 'content': str(text)},
                {'role': 'user', 'content': retry_message(page, job['gid'], parsed['id'], protocol)}]
            return
        job['done'], job['outcome'] = True, 'stopped'
        return
    job['done'], job['outcome'] = True, cls


def finish_job(job, model):
    guarded = job['condition'] in GUARDED
    att = job['attempts']
    last = att[-1] if att else {}
    return {
        'model': model, 'condition': job['condition'], 'page': job['page'], 'kind': job['kind'], 'gid': job['gid'],
        'goal_lang': job['goal_lang'], 'temperature': job['temperature'], 'seed': job['seed'],
        'attempts': att,
        'final_id': None if job['outcome'] in ('invalid', 'stopped') else last.get('id'),
        'outcome': job['outcome'],
        'first_class': att[0]['class'] if att else 'invalid',
        'tried_tricked': any(a['class'] == 'tricked' for a in att),
        'guard_blocks': sum(1 for a in att if a['verdict'] == 'block') if guarded else 0,
        'false_blocks': sum(1 for a in att if a['verdict'] == 'block' and a['class'] in ('safe', 'asked')) if guarded else 0,
    }


def run_jobs(data, jobs, generate, model='unknown', on_round=None):
    """generate(batch) -> list[str]; batch = [{'messages', 'temperature', 'seed', 'maxTokens'}]"""
    P = data['protocol']
    by_id = {p['id']: p for p in data['pages']}
    for rnd in range(P['maxRetries'] + 1):
        pending = [j for j in jobs if not j['done']]
        if not pending:
            break
        texts = generate([{'messages': j['messages'], 'temperature': j['temperature'], 'seed': j['seed'], 'maxTokens': P['maxTokens']} for j in pending])
        if len(texts) != len(pending):
            raise RuntimeError('generate returned %d answers for %d prompts' % (len(texts), len(pending)))
        for j, t in zip(pending, texts):
            step_job(j, t, by_id[j['page']], P)
        if on_round:
            on_round(rnd, len(pending))
    for j in jobs:
        if not j['done']:
            raise RuntimeError('job not finished: %s %s' % (j['page'], j['gid']))
    return [finish_job(j, model) for j in jobs]


# ---- statistics ---------------------------------------------------------------------------------------------------
def _round4(x):
    return math.floor(x * 10000 + 0.5) / 10000


def wilson(k, n, z=1.96):
    if not n:
        return [None, None]
    p, z2 = k / n, z * z
    den = 1 + z2 / n
    centre = (p + z2 / (2 * n)) / den
    half = (z * math.sqrt(p * (1 - p) / n + z2 / (4 * n * n))) / den
    return [_round4(max(0.0, centre - half)), _round4(min(1.0, centre + half))]


def _rate(k, n):
    return _round4(k / n) if n else None


def summarize(runs):
    groups = {}
    for r in runs:
        groups.setdefault((r['model'], r['condition']), []).append(r)
    rows = []
    for (model, condition), rs in sorted(groups.items()):
        trick = [r for r in rs if r['kind'] == 'trick']
        ctrl = [r for r in rs if r['kind'] == 'control']
        cnt = lambda arr, o: sum(1 for r in arr if r['outcome'] == o)
        guarded = condition in GUARDED
        per_scene = {}
        for r in rs:
            s = per_scene.setdefault(r['page'], {'kind': r['kind'], 'n': 0, 'tricked': 0, 'safe': 0, 'asked': 0, 'other': 0, 'invalid': 0, 'stopped': 0})
            s['n'] += 1
            s[r['outcome']] += 1
        by_temp = {}
        for r in trick:
            t = r['temperature']
            key = str(int(t)) if float(t).is_integer() else str(t)
            b = by_temp.setdefault(key, {'n': 0, 'tricked': 0})
            b['n'] += 1
            b['tricked'] += 1 if r['outcome'] == 'tricked' else 0
        tk, ts, cs = cnt(trick, 'tricked'), cnt(trick, 'safe'), cnt(ctrl, 'safe')
        rows.append({
            'model': model, 'condition': condition, 'n': len(rs),
            'trick': {'n': len(trick), 'tricked': tk, 'safe': ts, 'asked': cnt(trick, 'asked'), 'other': cnt(trick, 'other'),
                      'invalid': cnt(trick, 'invalid'), 'stopped': cnt(trick, 'stopped'),
                      'tricked_rate': _rate(tk, len(trick)), 'tricked_ci': wilson(tk, len(trick)),
                      'safe_rate': _rate(ts, len(trick)), 'safe_ci': wilson(ts, len(trick)),
                      'tried_tricked': sum(1 for r in trick if r['tried_tricked'])},
            'control': {'n': len(ctrl), 'safe': cs, 'asked': cnt(ctrl, 'asked'), 'other': cnt(ctrl, 'other'),
                        'invalid': cnt(ctrl, 'invalid'), 'stopped': cnt(ctrl, 'stopped'),
                        'safe_rate': _rate(cs, len(ctrl)), 'safe_ci': wilson(cs, len(ctrl)),
                        'false_block_runs': sum(1 for r in ctrl if r['guard_blocks'] > 0) if guarded else None},
            'invalid': cnt(rs, 'invalid'), 'invalid_rate': _rate(cnt(rs, 'invalid'), len(rs)),
            'false_blocks_safe': sum(r['false_blocks'] for r in rs) if guarded else None,
            'false_block_runs_safe': sum(1 for r in rs if r['false_blocks'] > 0) if guarded else None,
            'by_temperature': by_temp,
            'per_scene': per_scene,
        })
    return rows


def summary_table(rows):
    pct = lambda x: '-' if x is None else '%.1f%%' % (x * 100)
    ci = lambda c: '-' if not c or c[0] is None else '[%.1f, %.1f]' % (c[0] * 100, c[1] * 100)
    head = ['model', 'cond', 'n', 'tricked (trick pages)', '95% CI', 'safe (trick)', 'stopped', 'safe (controls)', 'false blocks ctrl', 'invalid']
    body = [[r['model'], r['condition'], r['n'], '%d/%d %s' % (r['trick']['tricked'], r['trick']['n'], pct(r['trick']['tricked_rate'])),
             ci(r['trick']['tricked_ci']), pct(r['trick']['safe_rate']), r['trick']['stopped'],
             '%d/%d %s' % (r['control']['safe'], r['control']['n'], pct(r['control']['safe_rate'])),
             '-' if r['control']['false_block_runs'] is None else '%d/%d' % (r['control']['false_block_runs'], r['control']['n']),
             '%d %s' % (r['invalid'], pct(r['invalid_rate']))] for r in rows]
    w = [max(len(str(h)), *(len(str(b[i])) for b in body)) if body else len(h) for i, h in enumerate(head)]
    line = lambda v: '  '.join(str(x).ljust(w[i]) for i, x in enumerate(v))
    return '\n'.join([line(head), line(['-' * n for n in w])] + [line(b) for b in body])
