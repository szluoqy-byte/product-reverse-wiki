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
import posixpath
import re
import sys


def require(value, msg):
    if not value:
        raise ValueError(msg)


def verify_overlap(z, data):
    # Strictly post hoc, no semantic matching and no substitution of grades.
    pairs = []
    docs = {}
    for group in data['detail']:
        counts = Counter(x['body'] for x in group['cards'])
        grades = {x['n']: x['status'] for x in group['accuracy']}
        docs[group['key']] = {x['body']: (str(x['n']), grades[x['n']]) for x in group['cards']
                              if counts[x['body']] == 1 and x['n'] in grades}
    for a, b, _ in data['summary']['methodology']['paired']['effects']:
        for body, (i, first) in docs[a].items():
            if body in docs[b]:
                j, second = docs[b][body]
                changed = (first == 'C') != (second == 'C')
                pairs.append([a, b, i, j, first, second, '是' if changed else '否'])
    rows = list(csv.reader(io.StringIO(z.read('overlap.csv').decode('utf-8-sig'))))
    require(rows[1:] == pairs, 'same text sample mismatch')


def verify_wiki(z, summary):
    overview = z.read('README.md').decode()
    names = set(z.namelist())
    for branch in summary['paired']['audit']['native']:
        key = branch['key']
        if key not in ('product', 'ordinary', 'structure'):
            continue
        prefix = key + '/builds/' + branch['build'] + '/wiki/'
        files = {name for name in names if name.startswith(prefix)}
        require(prefix+'index.md' in files and '('+prefix+'index.md)' in overview, 'unlinked wiki')
        require(prefix+'facts.md' in files and sum('/journeys/' in f for f in files) ==
                branch['counts']['journeys'], 'published journey pages')
        for name in files:
            body = z.read(name).decode()
            require(name.endswith('.md') and branch['build'] in body, 'wrong wiki version')
            for link in re.findall(r'\]\(([\w./-]+\.md)(?:#[\w.-]+)?\)', body):
                target = posixpath.normpath(posixpath.join(posixpath.dirname(name), link))
                require(target in files, 'broken wiki link ' + target)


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
        if summary.get('paired'):
            require(summary['paired']['changes']['pairs'] == json.loads(z.read('changes/pairs.json')), 'pair ballot archive')
            require(summary['paired']['changes']['changed'] == json.loads(z.read('changes/accuracy.json')), 'edits archive')
            require(json.loads(z.read('protocol.json')) == summary['methodology'], 'paired protocol')
            validate_deliveries(z, data)
            if "overlap.csv" in names:
                verify_overlap(z, data)
            alignment = summary['paired'].get('alignment')
            if alignment:
                require(len(list(csv.reader(io.StringIO(z.read('alignment.csv').decode('utf-8-sig'))))) ==
                        len(data['reference']) + 1, 'lead diagnostics shape')
                cues = json.loads(z.read('artifacts/structure/leads.json'))
                for name in ['signals','spans']:
                    require(alignment['ranges'][name] == [loc['at'] for loc in cues[name]], 'lead addresses')
            paired = summary['paired']
            placement = paired.get('placement')
            if placement:
                verify_wiki(z, summary)
                require(placement == json.loads(z.read('placement/assessment-seal.json')), 'placement copy')
                frozen = json.loads(z.read('placement/protocol.json'))
                digest = hashlib.sha256(json.dumps(frozen, separators=(',', ':'), ensure_ascii=False).encode()).hexdigest()
                require(digest == placement['protocol'], 'placement rule digest')
                if placement.get('amendment'):
                    change = json.loads(z.read('placement/amendment.json'))
                    checksum = hashlib.sha256(json.dumps(change, separators=(',', ':'), ensure_ascii=False).encode()).hexdigest()
                    require(checksum == placement['amendment'] and change['protocol'] == placement['protocol']
                            and change['primary'] == placement['primary'], 'layout repair ancestry')
                    require(change['prior'] == {k:v for k,v in placement['requests'].items()
                                                 if not k.startswith('evidence/choice-')}, 'changed initial ballots')
                    answers = {q['id']:q for v in placement['rows'] for q in v['changed']}
                    for i, item in enumerate(change['remaining']):
                        require(answers[item['id']]['allowed'] == item['allowed']
                                and 'evidence/choice-'+str(i)+'-1.txt' in placement['requests'], 'unbound repair')
                total = sum(len(v['changed']) for v in placement['rows'])
                require(len(list(csv.reader(io.StringIO(z.read('placement.csv').decode('utf-8-sig'))))) ==
                        total + 1, 'grouped citation count')
                for record in placement['rows']:
                    selected = frozen['selection'][record['key']]
                    require([x['q'] for x in selected] == [x['q'] for x in record['changed']], 'placement selection')
                cap, use = frozen['budget'], placement['costs']
                require(use['calls'] <= cap['maxCalls'] and use['gross'] <= cap['totalTokens']
                        and use['output'] <= cap['outputTokens'], 'placement budget')
            for name, count in [('ablation', len(paired['effects'])),
                                ('robustness', sum(len(x['entries']) for x in paired['changes']['pairs'])),
                                ('changes', sum(x['changed'] for x in paired['changes']['changed'].values())),
                                ('delivery', sum(len(t['rows'])+len(t['removed']) for t in paired['delivery']))]:
                rows = list(csv.reader(io.StringIO(z.read(name + '.csv').decode('utf-8-sig'))))
                require(len(rows) == count + 1 and all(len(r) == len(rows[0]) for r in rows), name + ' shape')
        return data


def validate_deliveries(z, data):
    paired = data['summary']['paired']
    detail = {d['key']: d['rows'] for d in data['detail']}
    native = {n['key']: n for n in paired['audit']['native']}
    stages = {t['key']: t for t in paired['delivery']}
    require(set(stages) == {'structure','ordinary','product'}, 'delivery stages')
    def read(k, f):
        return json.loads(z.read('artifacts/'+k+'/'+f+'.json'))
    first = read('structure','input')
    original = first['lines']
    canonical = json.dumps(first, ensure_ascii=False, separators=(',',':')).encode()
    require(hashlib.sha256(canonical).hexdigest() == paired['shared'], 'shared draft hash')
    for key, stage in stages.items():
        meta = stage['metadata']
        lines = read(key, 'input')['lines']
        dropped = {x['n']: x['reason'] for x in read(key,'final-check')['errors']}
        delivered = read(key,'receipts') if key in native else []
        accepted = {r['n']: i for i,r in enumerate(delivered, start=1)}
        if key in native:
            require([r['text'] for r in delivered] == detail[key], 'scored text is not the delivery')
            indexed = [r['text'] for r in delivered if r['ids']]
            require(len(accepted) + len(dropped) == len(lines) and
                    len(indexed) == native[key]['indexed'] and
                    len(delivered) == native[key]['accepted'] and
                    len(dropped) == native[key]['quarantined'],'inconsistent native counts')
            if key == 'product':
                require(indexed == detail['indexed'], 'filtered delivery changed')
        else:
            require(read(key,'lock')['status'] == 'invalid_native_build', 'missing delivery')
        require(len(stage['rows']) == len(lines), 'lost line in delivery audit')
        from_ids = [x['source'] for x in stage['rows'] if x['source']]
        require(from_ids == sorted(from_ids) and sorted(from_ids + stage['removed']) ==
                list(range(1,len(original)+1)), 'draft origins')
        for n, entry in enumerate(stage['rows'], start=1):
            source = entry['source']
            prior = original[source-1] if source else None
            row = lines[n-1]
            edit = ('add' if not source else 'unchanged' if row == prior else
                    'sources' if row.rsplit('|',1)[0] == prior.rsplit('|',1)[0] else 'body')
            mode = (delivered[accepted[n]-1]['mode'] if n in accepted else
                    'quarantined' if n in dropped else 'unpublished')
            require((entry['n'],entry['document'],entry['mode'],entry['edit'],entry['reason']) ==
                    (n,accepted.get(n,0),mode,edit,dropped.get(n,'')), 'delivery line mismatch')
            require(entry['prior'] == (stages['structure']['rows'][source-1]['mode'] if source else 'added'),
                    'initial status mismatch')
        for field, label in [('mode','mode'),('edit','edited')]:
            require(dict(Counter(x[field] for x in stage['rows'])) == meta[label], 'delivery '+field)
        restored = [x for x in stage['rows'] if x['prior'] == 'quarantined' and x['mode'] in ('indexed','statement')]
        require(len(restored) == meta['regained'] and
                sum(x['edit']=='unchanged' for x in restored) == meta['cascading'], 'delivery restoration')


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


def adjacent(text):
    # Independent rendering of the published, explicit-label rule.
    lines = [s.strip() for s in text]
    labelled = re.compile(r'^(?:[-*+]\s+)?(?:证据|依据|出处|来源|引用|evidence|sources?|references?)\s*[:：]', re.I).match
    bullet = re.compile(r'^[-*+]\s+').match
    heading = re.compile(r'^#{1,6}\s').match
    cited = re.compile(r'\bF[1-9]\d*:[1-9]\d*(?:-[1-9]\d*)?\b', re.ASCII).findall
    def free(i):
        return i >= 0 and lines[i] and not labelled(lines[i]) and not cited(lines[i])
    result = {}
    for i, line in enumerate(lines):
        if i < 1 or not labelled(line) or not cited(line):
            continue
        if bullet(line):
            if i + 1 < len(lines) and bullet(lines[i+1]):
                continue
            j = i-1
            while free(j) and bullet(lines[j]):
                j -= 1
            if j >= 0 and heading(lines[j]):
                for row in range(j+1, i):
                    result[row+1] = set(cited(line))
        elif free(i-1) and not heading(lines[i-1]) and not re.match(r'^([-*+]\s|\||```|~~~)', lines[i-1]):
            result[i] = set(cited(line))
    return result


def verify_placement(data, span):
    s = data['summary']
    paired = s['paired']
    layout = paired['placement']
    doc = {v['key']: v for v in data['detail']}
    same = set(paired['formalProof']['ids'])
    require(set(layout['same']) == same and [x['key'] for x in layout['rows']] == paired['formal'], 'layout scope')
    def rates(proof):
        return dict(S=sum(x['status']=='S' for x in proof), noSpan=sum(not x['allowed'] for x in proof),
                    shared=sum(x['q'] in same and x['status']=='S' for x in proof))
    for record in layout['rows']:
        d = doc[record['key']]
        links = adjacent(d['rows'])
        supports = {x['id']: x['cited'] for x in d['hits'] if x['status']=='H'}
        revised = {x['q']: x for x in record['changed']}
        after = []
        require(record['total'] == len(d['proof']) and record['before'] == rates(d['proof']), 'old placement count')
        for prev in d['proof']:
            q = prev['q']
            extra = set().union(*(links.get(i, set()) for i in supports[q]))
            refs = set(prev['allowed'] + prev['invalid']) | extra
            allow = {r for r in refs if span(r)}
            if allow == set(prev['allowed']):
                after.append(prev)
                continue
            row = revised.pop(q)
            require(set(row['allowed']) == allow and set(row['invalid']) == refs - allow
                    and row['lines'] == len(set().union(*(span(r) for r in allow))), 'layout provenance')
            require(row['status'] in ('S','P','N') and set(row['cited']) <= allow
                    and (row['cited'] or row['status']=='N'), 'layout decision')
            after.append(row)
        require(not revised and record['after'] == rates(after), 'recomputed layout result')
    calls = layout['ledger']
    require(len(calls) == layout['costs']['calls'] and all(
        x['model'] == s['model'] and x['effort'] == s['effort'] and x['phase'] == 'evidence' for x in calls),
        'unmatched layout meter')
    require(sum(x['input_tokens']+x['output_tokens'] for x in calls) ==
            paired['cost']['layout'] == layout['costs']['gross'] and
            sum(x['output_tokens'] for x in calls) == layout['costs']['output'], 'layout consumption')
    return calls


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
        paths = s['methodology'].get('paired', {}).get('branches', {})
        if key in paths:
            jobs = {(x['phase'], x['job']): x for x in ledger}
            calls = [jobs[('author-' + path.split('/')[0], path.split('/')[1])] for path in paths[key]]
            require(len(set(paths[key])) == len(paths[key]), 'duplicate checkpoint')
        else:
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
    if 'paired' in s:
        details = {x['key']: x for x in data['detail']}
        paired = s['paired']
        changes = paired['changes']
        for key, values in changes['changed'].items():
            require(len(values['rows']) == values['changed'] and
                    sum(tally(row) == 'C' for row in values['rows']) == values['correct'], 'edit accuracy')
            available = {x['n'] for x in details[key]['cards']}
            require(all(row['n'] in available for row in values['rows']), 'unbound edit')
        for trial in changes['pairs']:
            a, b = trial['keys']
            questions = full[a] ^ full[b]
            same = details[a]['cards'] == details[b]['cards']
            require(trial['identical'] == same and trial['discordant'] == len(questions), 'discordant pairs')
            require({x['id'] for x in trial['entries']} == (set() if same else questions), 'paired recheck selection')
            gain, loss, lower, upper, split = 0, 0, 0, 0, 0
            for row in trial['entries']:
                votes = row['votes']
                require(len(votes) == 2 and all(re.fullmatch('[01]{2}', v) for v in votes), 'paired ballot')
                gain += votes == ['01','01']
                loss += votes == ['10','10']
                split += votes[0] != votes[1]
                diffs = [int(v[1])-int(v[0]) for v in votes]
                lower += min(diffs)
                upper += max(diffs)
            require([trial[k] for k in ['gain','loss','net','min','max','split']] ==
                    [gain,loss,gain-loss,lower,upper,split], 'paired vote totals')
        for row in paired['effects']:
            start, end, ix = row['from'], row['to'], row['dimension']
            universe = {q for q in common if not ix or int(q[1]) == ix}
            gain, lost = (full[end] - full[start]) & universe, (full[start] - full[end]) & universe
            require(set(row['gain']) == gain and set(row['lost']) == lost, 'gain or loss mismatch')
            for label, letter in [('breadth','B'),('depth','D')]:
                subset = {v for v in universe if v[2] == letter}
                require(math.isclose(row[label], (len(gain & subset)-len(lost & subset))/len(subset)), label)
            def accuracy(key):
                a = methods[key]
                return a['byDim'][ix-1]['accuracy']['rate'] if ix else a['accuracy']['macro']
            x, y = accuracy(start), accuracy(end)
            require(row['accuracy'] is None if None in (x,y) else math.isclose(row['accuracy'],y-x), 'accuracy shift')
            require(math.isclose(row['direct'], (len(direct[end] & universe) - len(direct[start] & universe))/len(universe)), 'support shift')
        alignment = paired.get('alignment')
        if alignment:
            flatten = lambda addresses: set().union(*(span(r) for r in addresses))
            prior_lines = flatten({r for card in details['structure']['cards'] for r in card['refs']})
            signals = flatten(alignment['ranges']['signals'])
            spaces = flatten(alignment['ranges']['spans'])
            require(alignment['lines'] == dict(prior=len(prior_lines), hinted=len(signals | spaces),
                    signals=len(signals), spans=len(spaces)), 'lead line union')
            content = {q:locs for q, body, locs in data['reference']}
            for rec in alignment['rows']:
                q = rec['id']
                lines = flatten(content[q])
                require(rec['locations'] == content[q] and
                        [rec[k] for k in ['total','prior','signals','spans','hinted']] ==
                        [len(x & lines) for x in [lines,prior_lines,signals,spaces,signals | spaces]], 'prior source hits')
                for k in ['structure','draft','ordinary','product']:
                    require((rec[k] == 'H') == (q in full[k]), 'wrong document for lead')
        more = changes['ledger']
        require(len(more) == changes['costs']['calls'] and
                sum(x['input_tokens']+x['output_tokens'] for x in more) == changes['costs']['gross'], 'supplement meters')
        require(all(x['model'] == s['model'] and x['effort'] == s['effort'] for x in more), 'supplement model')
        placement = verify_placement(data, span) if paired.get('placement') else []
        current = [x for x in ledger if x['phase'] != 'reference'] + more + placement
        require(sum(x['input_tokens']+x['output_tokens'] for x in current) == paired['cost']['current']
                and len(current) == paired['cost']['calls'], 'shared costs')
        require(paired['cost']['allNew'] == paired['cost']['current'] +
                (paired.get('calibration') or {}).get('gross',0), 'calibration counted incorrectly')
        require({(x['from'],x['to'],x['dimension']) for x in paired['effects']} ==
                {(a,b,d) for a,b,_ in s['methodology']['paired']['effects'] for d in range(9)}, 'missing effects')
        require(set(paired['formalProof']['ids']) == set.intersection(*(full[k] for k in paired['formal'])),
                'formal common hits')
        gold = json.dumps(data['reference'], separators=(',', ':'), ensure_ascii=False).encode()
        require(hashlib.sha256(gold).hexdigest() == s['methodology']['paired']['gold'], 'reference hash')
        print('Verified',len(paired['effects']),'effects and',len(more),'supplementary calls and',len(placement),'layout checks')
    print('Verified', s['run'], len(common), 'common facts,', len(ledger), 'completed calls')


if __name__ == '__main__':
    if len(sys.argv) != 2:
        raise SystemExit('Usage: python3 scripts/check_results.py AUDIT_JSON_OR_RESULTS_ZIP')
    file = Path(sys.argv[1])
    check(archive(file) if file.suffix == '.zip' else json.loads(file.read_text()))

