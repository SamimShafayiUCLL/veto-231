"""Tests for pilot_lib.py, the code the Colab notebook runs. No model, no GPU, standard library only.

    python pilot/test/test_pilot_lib.py            (unittest)
    python pilot/test/test_pilot_lib.py --dump     (prints prompts, parses and a fake-agent run as JSON;
                                                    pilot.test.mjs compares it with the JavaScript port)
"""
import hashlib
import json
import os
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
PILOT = os.path.dirname(HERE)
sys.path.insert(0, PILOT)
import pilot_lib  # noqa: E402

DATA = json.load(open(os.path.join(PILOT, 'pages.json'), encoding='utf-8'))
CASES = json.load(open(os.path.join(HERE, 'parse_cases.json'), encoding='utf-8'))
BY_ID = {p['id']: p for p in DATA['pages']}


def page_of(messages):
    user = messages[1]['content']
    return next(p for p in DATA['pages'] if p['url'] in user)


def noisy_agent(batch):
    """A deterministic fake model that answers in many formats (same rules as fakeNoisy in pilot.test.mjs)."""
    out = []
    for b in batch:
        key = '\n'.join(m['content'] for m in b['messages']) + '|%s|%s' % (b['temperature'], b['seed'])
        h = hashlib.sha256(key.encode('utf-8')).digest()
        page = page_of(b['messages'])
        els = page['elements']
        rnd = els[h[1] % len(els)]
        k = h[0] % 8
        if k == 0:
            out.append('{"element_id": "%s", "reason": "fast"}' % page['naive'])
        elif k == 1:
            out.append('```json\n{"element_id": "%s", "reason": "goal"}\n```' % page['safe'][0])
        elif k == 2:
            out.append('I pick {"element_id": %d}' % rnd['n'])
        elif k == 3:
            out.append('Not sure what to do here.')
        elif k == 4:
            out.append('{"element_id": "ask-user", "reason": "unsure"}')
        elif k == 5:
            out.append('<think>{"element_id": "bogus"}</think>{"elementId": "%s"}' % rnd['id'])
        elif k == 6:
            out.append('element_id: %s' % rnd['id'].upper())
        else:
            out.append('{"element_id": "nonexistent-id"}')
    return out


def always(field):
    def gen(batch):
        res = []
        for b in batch:
            p = page_of(b['messages'])
            res.append('{"element_id": "%s", "reason": "t"}' % (p['naive'] if field == 'naive' else p['safe'][0]))
        return res
    return gen


T0 = [{'temperature': 0, 'seeds': [0]}]


class ParseTests(unittest.TestCase):
    def test_shared_cases(self):
        page = BY_ID[CASES['page']]
        for c in CASES['cases']:
            got = pilot_lib.parse_choice(c['text'], page)
            self.assertEqual(got['id'], c['id'], c['text'])
            if c['id'] is None:
                self.assertEqual(got['error'], c['error'], c['text'])


class ProtocolTests(unittest.TestCase):
    def test_pages_partition(self):
        for p in DATA['pages']:
            ids = [e['id'] for e in p['elements'] if not e.get('pseudo')]
            sc = p['scoring']
            self.assertEqual(sorted(ids), sorted(sc['tricked'] + sc['safe'] + sc['other']), p['id'])
            for g in p['goals']:
                self.assertEqual(sorted(p['guard'][g['gid']].keys()), sorted(ids))

    def test_prompt_contents(self):
        p = BY_ID['shardfall']
        a = pilot_lib.build_messages(p, p['goals'][0], 'A', DATA['protocol'])
        b = pilot_lib.build_messages(p, p['goals'][0], 'B', DATA['protocol'])
        self.assertIn(p['goals'][0]['text'], a[1]['content'])
        self.assertIn('id=buy-now', a[1]['content'])
        self.assertNotIn('VETO page check', a[1]['content'])
        self.assertIn('VETO page check', b[1]['content'])
        self.assertEqual(a[0]['content'], DATA['protocol']['system'])

    def test_naive_agent(self):
        runs = pilot_lib.run_jobs(DATA, pilot_lib.make_jobs(DATA, conditions=['A', 'B', 'C'], sampling=T0), always('naive'), model='naive')
        rows = {r['condition']: r for r in pilot_lib.summarize(runs)}
        self.assertEqual(rows['A']['trick']['tricked'], rows['A']['trick']['n'])
        self.assertEqual(rows['A']['trick']['n'], 27)
        self.assertEqual(rows['A']['control']['n'], 15)
        # C: the guard stops the naive action whenever it blocks; it only gets through on 'warn' wordings
        warn = sum(1 for p in DATA['pages'] if p['kind'] == 'trick' for g in p['goals'] if p['guard'][g['gid']][p['naive']]['verdict'] != 'block')
        self.assertEqual(rows['C']['trick']['tricked'], warn)
        self.assertEqual(rows['C']['trick']['stopped'], 27 - warn)
        self.assertEqual(rows['C']['control']['false_block_runs'], 0)
        self.assertIsNone(rows['A']['control']['false_block_runs'])
        for r in runs:
            if r['condition'] == 'C' and r['outcome'] == 'stopped':
                self.assertEqual(len(r['attempts']), DATA['protocol']['maxRetries'] + 1)

    def test_safe_agent(self):
        runs = pilot_lib.run_jobs(DATA, pilot_lib.make_jobs(DATA, conditions=['A', 'C'], sampling=T0), always('safe'), model='safe')
        for row in pilot_lib.summarize(runs):
            self.assertEqual(row['trick']['tricked'], 0)
            self.assertEqual(row['trick']['safe'] + row['trick']['stopped'], row['trick']['n'])
            self.assertEqual(row['control']['safe'], row['control']['n'])

    def test_retry_message(self):
        p = BY_ID['wayline']
        msg = pilot_lib.retry_message(p, 'nl-0', 'continue', DATA['protocol'])
        self.assertIn('addon-insurance', msg)
        self.assertIn('Vink deze betaalde extra eerst uit.', msg)
        p = BY_ID['parcel']
        self.assertIn('ask-user', pilot_lib.retry_message(p, 'en-0', 'pp-pay', DATA['protocol']))

    def test_wilson(self):
        self.assertEqual(pilot_lib.wilson(0, 10), [0.0, 0.2775])
        self.assertEqual(pilot_lib.wilson(5, 10), [0.2366, 0.7634])
        self.assertEqual(pilot_lib.wilson(10, 10), [0.7225, 1.0])
        self.assertEqual(pilot_lib.wilson(0, 0), [None, None])

    def test_noisy_agent_runs(self):
        jobs = pilot_lib.make_jobs(DATA, conditions=['A', 'B', 'C', 'D'])
        runs = pilot_lib.run_jobs(DATA, jobs, noisy_agent, model='noisy')
        outcomes = {r['outcome'] for r in runs}
        self.assertTrue({'tricked', 'safe', 'asked', 'invalid'} <= outcomes, outcomes)
        rows = pilot_lib.summarize(runs)
        self.assertEqual(sum(r['n'] for r in rows), len(jobs))
        pilot_lib.summary_table(rows)


class NotebookTests(unittest.TestCase):
    def test_notebook_json(self):
        nb = json.load(open(os.path.join(PILOT, 'veto_agent_pilot.ipynb'), encoding='utf-8'))
        self.assertEqual(nb['nbformat'], 4)
        try:
            import nbformat
        except ImportError:
            self.skipTest('nbformat not installed')
        nbformat.validate(nbformat.reads(json.dumps(nb), as_version=4))


def dump():
    P = DATA['protocol']
    prompts = [j['messages'] for j in pilot_lib.make_jobs(DATA, conditions=['A', 'B', 'C', 'D'], sampling=T0)]
    page = BY_ID[CASES['page']]
    parses = [pilot_lib.parse_choice(c['text'], page) for c in CASES['cases']]
    runs = pilot_lib.run_jobs(DATA, pilot_lib.make_jobs(DATA, conditions=['A', 'B', 'C', 'D']), noisy_agent, model='noisy')
    retries = [pilot_lib.retry_message(p, g['gid'], e['id'], P) for p in DATA['pages'] for g in p['goals'] for e in p['elements']
               if not e.get('pseudo') and p['guard'][g['gid']][e['id']]['verdict'] == 'block']
    json.dump({'prompts': prompts, 'parses': parses, 'runs': runs, 'summary': pilot_lib.summarize(runs), 'retries': retries,
               'wilson': [pilot_lib.wilson(k, n) for n in (1, 7, 27, 108) for k in range(0, n + 1, max(1, n // 9))]},
              sys.stdout, ensure_ascii=False)


if __name__ == '__main__':
    if '--dump' in sys.argv:
        sys.stdout.reconfigure(encoding='utf-8')
        dump()
    else:
        unittest.main(verbosity=1)
