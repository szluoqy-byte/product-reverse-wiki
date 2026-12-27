"""Recompute the reported counts with Python's standard library only.

Accept a results zip or one audit.json. Checks consistency, not truthfulness or
authenticity. Never unpacks files from an archive or calls a model.
"""
from collections import Counter
from pathlib import Path
from zipfile import ZipFile
import csv
import hashlib
import io
import json
import math
import re
import sys


def require(value, msg):
    if not value:
        raise ValueError(msg)


def archive(path):
    with ZipFile(path) as z:
        checks = dict()
        for line in z.read('SHA256SUMS.txt').decode().splitlines():
            expected, name = line.split('  ', 1)
            require(name not in checks and hashlib.sha256(z.read(name)).hexdigest() == expected, name)
            checks[name] = expected
        names = z.namelist()
        require(len(set(names)) == len(names) and set(names) == {*checks, 'SHA256SUMS.txt'}, 'unexpected file')
        data = json.loads(z.read('audit.json'))
        summary = data['summary']
        require(summary == json.loads(z.read('results.json')), 'summary copies differ')
        require(data['reference'] == json.loads(z.read('reference.json')), 'reference copies differ')
        for d in data['detail']:
            method = next(m for m in summary['methods'] if m['key'] == d['key'])
            ext = '.jsonl' if method['adapter'] == 'semantic' else '.md'
            original = z.read('reviewed/' + d['key'] + ext).decode()
            require(original == '\n'.join(d['rows']) + '\n', 'wrong original document')
        n = len(summary['arms'])
        for name, count in [('facts', n * summary['questions']), ('dimensions', 8 * n),
                            ('accuracy', sum(len(a['accuracy']) for a in data['detail'])),
                            ('pairings', n * (n - 1) * 11), ('usage', summary['costs']['total']['calls'])]:
            rows = list(csv.reader(io.StringIO(z.read(name + '.csv').decode('utf-8-sig'))))
            require(len(rows) == count + 1 and all(len(r) == len(rows[0]) for r in rows), name + ' shape')
        return data


def tally(row):
    votes = row['votes']
    agreed = votes[0]['status'] == votes[1]['status']
    require(agreed == row['agreed'] and len(votes) == (2 if agreed else 3), row['id'])
    winner = votes[-1]['status']
    sources = {s for v in votes if v['status'] == winner for s in v['cited']}
    require(winner == row['status'] and sources == set(row['cited']), 'decision ' + row['id'])
    return winner


def check_score(a, expected, count, label):
    require(a['n'] == count and a[label] == expected, 'denominator or numerator')
    require((a['rate'] is None if not count else math.isclose(a['rate'], expected / count)), 'rate')


def check(data):
    s = data['summary']
    common = {x[0] for x in data['reference']}
    n = s['methodology']['references']['perAxis']
    require(len(common) == s['questions'] == 16 * n == len(data['reference']), 'reference count')
    require(Counter(x[:3] for x in common) == Counter({'Q'+str(i)+t: n for i in range(1, 9) for t in 'BD'}), 'grid')
    methods = {a['key']: a for a in s['arms']}
    files = {x['key']: x['lines'] for x in data['files']}

    def span(value):
        match = re.fullmatch(r'(F[1-9][0-9]*):([1-9][0-9]*)(?:-([1-9][0-9]*))?', value)
        if not match:
            return None
        key, lo, hi = match.groups()
        end = int(hi or lo)
        if key not in files or not int(lo) <= end <= files[key]:
            return None
        return {(key, line) for line in range(int(lo), end + 1)}

    require(all(span(r) for _, _, refs in data['reference'] for r in refs), 'invalid source locator')
    scope = {x['id'] for x in data.get('eligibility', []) if x['keep']}
    require(len(methods) == len(data['detail']) == len(s['arms']) == len(s['methods']), 'arm count')
    ledger = s['costs']['ledger']
    require(len(ledger) == s['costs']['total']['calls'], 'missing calls')
    cap = s['methodology']['budget']
    identities, full, direct = set(), {}, {}
    for row in ledger:
        require(row['model'] == s['model'] and row['effort'] == s['effort'] and not row['tools'], 'different model or tools')
        identities.add((row['phase'], row['job']))
    require(len(identities) == len(ledger), 'duplicate phase/job')
    require(sum(x['input_tokens'] + x['output_tokens'] for x in ledger) == s['costs']['total']['gross'], 'ledger total')
    for d in data['detail']:
        key = d['key']
        a = methods[key]
        require(key not in full, 'duplicate author')
        rows = {v['id']: tally(v) for v in d['hits']}
        require(len(rows) == len(d['hits']) and set(rows) == common, 'unpaired hits')
        hit = {i for i, v in rows.items() if v == 'H'}
        proof = {v['q']: v['status'] for v in d['proof']}
        require(set(proof) == hit and len(proof) == len(d['proof']), 'proof coverage')
        cards = {x['n']: x for x in d['cards']}
        statements = {x['id']: x for x in d['hits']}
        for row in d['proof']:
            spans = {ref for i in statements[row['q']]['cited'] for ref in cards[i]['refs']}
            require(spans == set(row['allowed']) | set(row['invalid']), 'missing or added proof')
            valid = {value: span(value) for value in spans if span(value)}
            require(set(valid) == set(row['allowed']) and spans - set(valid) == set(row['invalid']), 'proof spans')
            require(len(set().union(*valid.values())) == row['lines'], 'deduplicated line count')
            require(set(row['cited']) <= set(row['allowed']) and (row['cited'] or row['status'] == 'N'), 'unattached evidence')
        confirmed = {i for i, v in proof.items() if v == 'S'}
        full[key], direct[key] = hit, confirmed
        scoped = next(row for row in s['sensitivity']['rows'] if row['key'] == key)
        check_score(scoped['overall'], len(hit & scope), len(scope), 'H')
        indexes = lambda xs: Counter((x['n'], x['dim']) for x in xs)
        require(indexes(d['accuracy']) == indexes(d['frame']['draw']) == indexes(d['focus']), 'unpaired samples')
        require(len({x['n'] for x in d['accuracy']}) == len(d['accuracy']), 'repeated sample')
        for x in d['focus']:
            require(x['quote'] and x['quote'] in cards[x['n']]['body'], 'missing exact excerpt')
        macro = []
        for ix, result in enumerate([a, *a['byDim']]):
            qs = common if not ix else {v for v in common if v[1] == str(ix)}
            for name, suffix in [('overall', ''), ('breadth','B'), ('depth','D')]:
                ids = {i for i in qs if not suffix or i[2] == suffix}
                check_score(result[name], len(ids & hit), len(ids), 'H')
                support = result[name]['support']
                require(support['n'] == len(ids & hit) and support['S'] == len(ids & confirmed), 'support rate')
                require(math.isclose(result[name]['traced'], len(ids & confirmed) / len(ids)), 'trace denominator')
            sample = [x for x in d['accuracy'] if not ix or x['dim'] == ix]
            correct = sum(tally(x) == 'C' for x in sample)
            check_score(result['accuracy'], correct, len(sample), 'C')
            if ix and sample:
                macro.append(correct / len(sample))
        require((math.isclose(a['accuracy']['macro'], sum(macro) / 8)
                 if len(macro) == 8 else a['accuracy']['macro'] is None), 'macro')
        calls = [x for x in ledger if x['phase'] == 'author-' + key]
        output = sum(x['output_tokens'] for x in calls)
        gross = output + sum(x['input_tokens'] for x in calls)
        require(gross == a['totals']['gross'] and output == a['totals']['output'] and len(calls) == a['totals']['calls'], 'author cost')
        require((gross <= cap['totalTokens'] and output <= cap['outputTokens'] and len(calls) <= cap['maxCalls'])
                or a['producerStatus'] in ('budget_guard','over_limit'), 'unreported cap breach')
        print(key, 'H', len(hit), 'H+S', len(confirmed), 'C/sample', a['accuracy']['C'], '/', a['accuracy']['n'], 'tokens', gross)
    common_hits = set.intersection(*full.values())
    require(common_hits == set(s['commonProof']['ids']), 'common hit subset')
    for row in s['commonProof']['rows']:
        require(row['shared']['support']['S'] == len(common_hits & direct[row['key']]), 'shared direct hits')
    require(len(s['compare']) == len(methods) * (len(methods) - 1), 'pair count')
    for pair in s['compare']:
        for target, sets in [(pair, full), (pair['direct'], direct)]:
            left, right = sets[pair['left']], sets[pair['right']]
            p = target['overall']
            require([p[k] for k in ('both', 'leftOnly', 'rightOnly', 'neither')] ==
                    [len(left & right), len(left - right), len(right - left), len(common - left - right)], 'paired totals')
    print('Verified', s['run'], len(common), 'common facts,', len(ledger), 'completed calls')


if __name__ == '__main__':
    if len(sys.argv) != 2:
        raise SystemExit('Usage: python3 scripts/check_results.py AUDIT_JSON_OR_RESULTS_ZIP')
    file = Path(sys.argv[1])
    check(archive(file) if file.suffix == '.zip' else json.loads(file.read_text()))

