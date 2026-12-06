"""Rebuild UI-scoped codebook and labeled distribution from saved public source."""
import csv
import hashlib
import json
import re
from collections import Counter
from pathlib import Path

OUT = Path(__file__).resolve().parent
BASE = OUT.parent
PAGE = 'pastArrival_app_chunk_10.source.js'
COMMON = 'pastArrival_common_3038.source.js'
page = (OUT / PAGE).read_text(encoding='utf-8')
common = (OUT / COMMON).read_text(encoding='utf-8')
manifest = json.loads((OUT / 'pastArrival_download_manifest.json').read_text(encoding='utf-8'))
for source in manifest:
    assert source['status'] == 200
    assert hashlib.sha256((OUT / source['file']).read_bytes()).hexdigest() == source['sha256']
terms = ['queryKey:["pastArrival"', 'pastArrivalList', 'm=l(3403)', 'z=[E,_,B]',
         'n=(z[t].data||[]).map', 'return{...e,timeStr:s,minutes:i}', 'i=e.density', 'children:(0,m.rJ)(i)']
snippets = []
for term in terms:
    offset = page.index(term)
    snippets.append(dict(file=PAGE, source_line=1, character_offset_1_based=offset + 1,
                         term=term, snippet=page[max(0, offset - 50):offset + 300]))
start = common.index('3403:')
end = common.index('4846:', start)
module = common[start:end]
snippets.append(dict(file=COMMON, source_line=1, character_offset_1_based=start + 1, snippet=module))
labels = {0: ''}
labels.update({int(code): label for code, label in re.findall(r'case ([1-4]):return"([^"]*)"', module)})
colors = {int(code): color for code, color in re.findall(r'([0-4]):\{localeId:"[^"]*",color:"([^"]*)"', module)}
assert set(labels) == set(colors) == set(range(5))
rows = [dict(raw_density_code=code, public_ui_label=labels[code], ui_color=colors[code],
             meaning_scope='GBIS_public_pastArrival_UI_as_downloaded_20261128', passenger_count='',
             remaining_seat_count='', queue_people='', status='blank_label' if code == 0 else 'categorical_ui_label')
        for code in range(5)]


def write(name, records):
    with (OUT / name).open('w', encoding='utf-8-sig', newline='') as stream:
        writer = csv.DictWriter(stream, fieldnames=list(records[0]))
        writer.writeheader()
        writer.writerows(records)


write('density_public_past_ui_codebook.csv', rows)
codebook = dict(status='confirmed_public_historical_UI_mapping_only', mapping=rows,
                source_downloads=manifest, evidence=snippets,
                call_chain=['query function o returns response.msgBody.pastArrivalList',
                            'z[t].data maps returned events and preserves density through object spread',
                            'renderer passes event.density to imported module3403.rJ'],
                scope_limits=['UI category labels only; no passenger, remaining-seat or queue count conversion.',
                              'Numeric strings are not assumed to pass rJ strict numeric membership.',
                              'Code 0 is an empty display label, not an empty vehicle.',
                              'No version-history guarantee for every archived collection date; raw-code CSVs remain untouched.'])
(OUT / 'density_public_past_ui_codebook.json').write_text(json.dumps(codebook, ensure_ascii=False, indent=2), encoding='utf-8')
counts, types = Counter(), Counter()
for line in (BASE / 'sanitized_source_events.jsonl').open(encoding='utf-8'):
    source = json.loads(line)
    event = source['event']
    if str(event.get('routeId')) != '233000378' or 'density' not in event:
        continue
    value = event['density']
    types[type(value).__name__] += 1
    time = event.get('arrivalDate') or event.get('depatureDate') or event.get('RArrivalDate') or ''
    hour = int(time[11:13]) if time else ''
    label = labels.get(value, '') if type(value) is int else ''
    status = 'numeric_ui_category' if type(value) is int and value in range(1, 5) else 'numeric_zero_empty_label' if type(value) is int and value == 0 else 'unknown_or_renderer_type_mismatch'
    counts[(source['service_date'], hour, str(value), type(value).__name__, label, status)] += 1
distribution = [dict(service_date=day, clock_hour=hour, density_raw=value, provider_value_python_type=kind,
                     public_historical_ui_label=label, event_count=count, interpretation_status=status,
                     scope='public_historical_UI_label_not_passenger_count', codebook='density_public_past_ui_codebook.json')
                for (day, hour, value, kind, label, status), count in sorted(counts.items())]
write('h404_density_public_ui_distribution.csv', distribution)
with (BASE / 'h404_density_raw_distribution.csv').open(encoding='utf-8-sig') as stream:
    raw = {(r['service_date'], int(r['clock_hour']) if r['clock_hour'] else '', r['density_raw']): int(r['event_count'])
           for r in csv.DictReader(stream)}
assert raw == {(r['service_date'], r['clock_hour'], r['density_raw']): r['event_count'] for r in distribution}
result = dict(status='PASS', required_call_chain_terms=len(terms), verified_numeric_category_labels=4,
              all_downloads_http_200=True, hashes_match=True, raw_density_csv_modified=False,
              h404_raw_provider_density_types=dict(types), h404_labeled_events=sum(counts.values()),
              labeled_distribution_rows=len(distribution), raw_distribution_totals_match=True,
              renderer_accepts_strings_as_labels=False, h404_route_type='13')
(OUT / 'density_public_past_ui_verification.json').write_text(json.dumps(result, indent=2), encoding='utf-8')
print(json.dumps(result))
