"""Preserve route/segment matches as candidates, without assigning coordinates."""
import csv
import hashlib
import json
from collections import Counter, defaultdict
from pathlib import Path

HERE = Path(__file__).resolve().parent
CITY = '\ud654\uc131'

def load(name):
    with (HERE / name).open(encoding='cp949', newline='') as handle:
        return list(csv.DictReader(handle))

def main():
    signals = load('road_signal_csv.source')
    totals = load('road_ledger_totals.source.csv')
    length = load('road_ledger_length.source.csv')
    fields = list(totals[0])
    groups = defaultdict(list)
    for row in totals:
        groups[(int(row[fields[0]]), int(row[fields[1]]))].append(row)
    signal_fields = list(signals[0])
    candidates = []
    for ordinal, signal in enumerate(signals, 1):
        key = tuple(int(signal[signal_fields[i]]) for i in range(2))
        matches = groups.get(key, [])
        relevant = [r for r in matches if CITY in (r[fields[5]] + r[fields[6]])]
        if relevant:
            candidates.append({
                'source_row': ordinal,
                **signal,
                'segment_match_count': len(matches),
                'hwaseong_endpoint_match_count': len(relevant),
                'segment_evidence': json.dumps([
                    {k: r[k] for k in fields[:7]} for r in matches
                ], ensure_ascii=False),
                'location_status': 'unverified_route_segment_candidate',
            })
    out = HERE / 'hwaseong_mentioned_segment_signal_candidates.csv'
    with out.open('w', encoding='utf-8-sig', newline='') as handle:
        writer = csv.DictWriter(handle, fieldnames=list(candidates[0]))
        writer.writeheader()
        writer.writerows(candidates)
    coordinate_fields = list(length[0])[-4:]
    report = {
        'signal_source_records': len(signals),
        'signal_exact_duplicate_rows': len(signals) - len({tuple(r.values()) for r in signals}),
        'signal_types': dict(Counter(r[signal_fields[4]] for r in signals)),
        'total_source_records': len(totals),
        'total_distinct_route_segment_keys': len(groups),
        'total_duplicate_route_segment_keys': sum(len(v) > 1 for v in groups.values()),
        'length_source_records': len(length),
        'length_nonempty_coordinate_counts': {k: sum(bool(r[k].strip()) for r in length) for k in coordinate_fields},
        'candidate_rows': len(candidates),
        'candidate_rule': 'normalized route and segment match any totals row whose start or end name mentions Hwaseong',
        'candidate_limitation': 'Not a confirmed Hwaseong or Manse-gu facility location; no geometry or unique segment identity is available.',
        'sources': {},
    }
    ids = {
        'road_signal_csv.source': '9P9YYAC2I8R1ALT2TVY433947349',
        'road_ledger_totals.source.csv': 'QD4V1PNXNKMGRSY8NAOD35236289',
        'road_centerline_ip.source.csv': 'ZOKKPVVZZEKQME6KZN8H33894561',
        'road_ledger_length.source.csv': '2VXKOVVSO9HKO8X98UFJ33953304',
    }
    for name, iid in ids.items():
        data = (HERE / name).read_bytes()
        report['sources'][name] = {
            'url': f'https://data.gg.go.kr/portal/data/sheet/downloadSheetData.do?infId={iid}&infSeq=1&downloadType=C',
            'referer': f'https://data.gg.go.kr/portal/data/service/selectServicePage.do?infId={iid}&infSeq=1',
            'downloaded_on': '2026-11-26',
            'encoding': 'cp949',
            'bytes': len(data),
            'sha256': hashlib.sha256(data).hexdigest(),
        }
    (HERE / 'road_candidates.validation.json').write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps(report, ensure_ascii=False, indent=2))

if __name__ == '__main__':
    main()
