"""Add officially documented historical-name joins, preserving raw addresses."""
import csv
import hashlib
import json
import re
from collections import Counter, defaultdict
from pathlib import Path

from analyze_ids import HERE, SOURCE, TOWNS, read_csv, write_csv, key

HISTORY = 'https://www.hscity.go.kr/www/intro/gnrlSttus/ctyhllHist.jsp'
EUM = 'https://www.eum.go.kr/web/in/al/alBoardDet.jsp?bd_type=1&gbn=I&pageNo=64&seq=347'
ALIASES = {
    '우정면': ('우정읍', '2003-06-14', HISTORY),
    '향남면': ('향남읍', '2007-01-29', HISTORY),
    '남양동': ('남양읍', '2014-10-20', HISTORY),
    '신남동': ('남양읍', '2014-11-05 announcement', EUM),
    '북양동': ('남양읍', '2014-11-05 announcement', EUM),
}

def main():
    source_meta = json.loads((HERE.parent / 'review/historical_name_sources.json').read_text(encoding='utf-8'))
    for record in source_meta:
        raw = (HERE.parent / 'review' / record['file']).read_bytes()
        assert hashlib.sha256(raw).hexdigest() == record['sha256']
    towns = {r['town_name'] for r in read_csv(TOWNS, 'utf-8-sig')}
    signals = read_csv(SOURCE / 'road_signal_csv.source', 'cp949')
    totals = read_csv(SOURCE / 'road_ledger_totals.source.csv', 'cp949')
    sf, tf = list(signals[0]), list(totals[0])
    groups = defaultdict(list)
    for ordinal, row in enumerate(totals, 1):
        groups[key(row, tf)].append((ordinal, row))

    def classify(address):
        if '화성시' not in address:
            return {'town': '', 'rule': 'other_or_unknown', 'source_url': ''}
        tokens = set(address.split())
        current = sorted(tokens & towns)
        if len(current) == 1:
            return {'town': current[0], 'rule': 'current_town_name', 'source_url': str(TOWNS.name)}
        matching = [name for name in ALIASES if name in tokens]
        if len(matching) == 1:
            original = matching[0]
            town, date, url = ALIASES[original]
            return {'town': town, 'rule': f'official_historical_name:{original}', 'effective_date_or_announcement': date, 'source_url': url}
        return {'town': '', 'rule': 'other_or_unknown', 'source_url': ''}

    evidence = []
    statuses = {}
    for (route, segment), records in sorted(groups.items()):
        matches = []
        flags = []
        historical = False
        for ordinal, row in records:
            start, end = classify(row[tf[5]]), classify(row[tf[6]])
            matches.append({'totals_source_row': ordinal, **{k: row[k] for k in tf[:7]}, 'start_address_join': start, 'end_address_join': end})
            flags.append(bool(start['town'] and end['town']))
            historical |= start['rule'].startswith('official_historical') or end['rule'].startswith('official_historical')
        status = ('all_total_alternatives_both_endpoints_in_manse' if all(flags)
                  else 'some_total_alternatives_both_endpoints_in_manse' if any(flags)
                  else 'not_both_endpoints_in_manse')
        statuses[(route, segment)] = (status, historical)
        evidence.append({'route_id_normalized': route, 'segment_id_normalized': segment,
                         'status': status, 'official_historical_name_used': historical,
                         'total_rows_matching_key': len(records),
                         'original_records_and_address_joins': json.dumps(matches, ensure_ascii=False)})
    write_csv('route_segment_official_historical_name_evidence.csv', evidence)
    selected, all_rows = [], []
    for ordinal, row in enumerate(signals, 1):
        route_segment = key(row, sf)
        status, historical = statuses.get(route_segment, ('id_not_found_in_totals', False))
        output = {'signal_source_row': ordinal, 'route_id_normalized': route_segment[0], 'segment_id_normalized': route_segment[1], **row,
                  'historical_name_id_status': status, 'official_historical_name_used': historical,
                  'location_status': 'road_segment_endpoint_candidate_not_spatially_verified'}
        all_rows.append(output)
        if status == 'all_total_alternatives_both_endpoints_in_manse':
            selected.append(output)
    write_csv('all_signals_with_official_historical_name_status.csv', all_rows)
    write_csv('manse_gu_road_signal_by_official_historical_name_candidates.csv', selected)
    strict_path = HERE / 'manse_gu_road_signal_both_current_endpoint_candidates.csv'
    strict = read_csv(strict_path, 'utf-8-sig')
    assert {r['signal_source_row'] for r in strict} <= {str(r['signal_source_row']) for r in selected}
    for output in selected:
        source = signals[output['signal_source_row'] - 1]
        assert all(output[k] == v for k, v in source.items())
    counts = Counter(r['historical_name_id_status'] for r in all_rows)
    alias_rows = [{'original_name': original, 'current_town': town, 'effective_date_or_announcement': date, 'source_url': url} for original, (town, date, url) in ALIASES.items()]
    write_csv('official_historical_name_crosswalk.csv', alias_rows)
    report = {'signal_source_rows': len(signals), 'selected_candidate_rows': len(selected),
              'selected_route_segment_ids': len({(r['route_id_normalized'], r['segment_id_normalized']) for r in selected}),
              'strict_current_name_candidate_rows': len(strict),
              'additional_rows_from_official_aliases': len(selected) - len(strict),
              'status_counts': dict(counts),
              'all_original_signal_fields_preserved': True,
              'raw_total_addresses_preserved': True,
              'historical_source_metadata': source_meta,
              'strict_current_file_sha256_preserved': hashlib.sha256(strict_path.read_bytes()).hexdigest(),
              'limitation': 'Both endpoints join to Manse-gu towns for every totals alternative, but intermediate road geometry is missing. Candidate location is not spatially confirmed. Apparent misspellings such as Seongsan-myeon and Paengseong-eup are not corrected.'}
    (HERE / 'historical_name_validation.json').write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps(report, ensure_ascii=False, indent=2))

if __name__ == '__main__':
    main()
