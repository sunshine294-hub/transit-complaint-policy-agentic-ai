"""Acquire public fare rules and join archived GBIS route types to basic fare tables.

No API keys or personal data are used. This is not a journey fare calculator.
"""
import argparse
import csv
import hashlib
import json
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
from urllib.request import Request, urlopen
from bs4 import BeautifulSoup

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
REG = ROOT / 'data/followup/service/manse_route_registry_20261125'
BASE = ROOT / 'data/transit/fares_20261128'
URLS = {
    'transfer_qa': 'https://www.gg.go.kr/contents/contents.do?ciIdx=1226&menuId=2989',
    'fare_examples': 'https://www.gg.go.kr/contents/contents.do?ciIdx=758&menuId=2534',
    'h404_route_detail': 'https://m.gbis.go.kr/api/routeDetail?routeId=233000378',
    'hu_route_list': 'https://www.hu.or.kr/www/M040000/M040800/M0408002/M04080021.jsp',
    'hu_transport_terms': 'https://www.hu.or.kr/www/M040000/M040800/M0408006/M04080061.jsp',
}


def dump(name, value):
    (HERE / name).write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def acquire():
    records = []
    for name, url in URLS.items():
        row = {'name': name, 'url': url, 'requested_at_utc': datetime.now(timezone.utc).isoformat()}
        suffix = 'json' if name == 'h404_route_detail' else 'html'
        path = HERE / (name + '.source.' + suffix)
        try:
            with urlopen(Request(url, headers={'User-Agent': 'Mozilla/5.0', 'Accept': 'text/html,application/json'}), timeout=25) as response:
                blob = response.read()
                row.update(http_status=response.status, bytes=len(blob), final_url=response.url)
                if response.status != 200:
                    raise ValueError('non_success')
                if suffix == 'json':
                    if not json.loads(blob).get('record'):
                        raise ValueError('empty_route_record')
                else:
                    soup = BeautifulSoup(blob, 'html.parser')
                    if not soup.find('html'):
                        raise ValueError('not_html')
                path.write_bytes(blob)
                row.update(status='downloaded', file=path.name, sha256=digest(path))
        except Exception as error:
            row.update(status='failed', error_type=type(error).__name__, http_status=getattr(error, 'code', row.get('http_status')))
        records.append(row)
    dump('download_status.json', records)
    print(json.dumps([{k: r.get(k) for k in ('name', 'status', 'http_status', 'bytes')} for r in records]))


def build():
    for path in HERE.glob('*.source.html'):
        soup = BeautifulSoup(path.read_bytes(), 'html.parser')
        for item in soup(['script', 'style']):
            item.decompose()
        for image in soup.find_all('img'):
            if image.get('alt'):
                image.replace_with(image['alt'])
        (HERE / path.name.replace('.source.html', '.extracted.txt')).write_text(soup.get_text('\n', strip=True), encoding='utf-8')
    raw = [json.loads(line) for line in (REG / 'gbis_manse_route_registry.source.jsonl').open(encoding='utf-8-sig')]
    details = [r for r in raw if r['endpoint'] == 'routeDetail']
    field_counts = Counter(k for r in details for k in r['payload'].get('record', {}))
    monetary_fields = [k for k in field_counts if any(word in k.lower() for word in ('fare', 'charge', 'fee', 'price'))]
    routes = list(csv.DictReader((REG / 'manse_route_terminal_service.csv').open(encoding='utf-8-sig')))
    fare_blob = json.loads((BASE / 'base_fares.json').read_text(encoding='utf-8'))
    fares = fare_blob['fares']
    mapping = {'13': '일반', '11': '직행좌석', '12': '좌석', '14': '광역급행', '16': '경기순환'}
    output = []
    for r in routes:
        fare_type = mapping.get(r['routeTypeCd'])
        if r['routeTypeCd'] == '30' and '화성시' in r['adminName']:
            fare_type = '마을'
        for age in ('adult', 'youth', 'child'):
            for payment in ('transport_card', 'cash'):
                candidates = [f for f in fares if f['route_type'] == fare_type and f['age_group'] == age and f['payment'] == payment]
                f = candidates[0] if len(candidates) == 1 else None
                mode = 'base_fare_only' if r['routeTypeCd'] in ('11', '12', '30') else 'unknown'
                output.append({'route_id': r['route_id'], 'route_name': r['routeName'], 'route_type_code': r['routeTypeCd'], 'admin_name': r['adminName'], 'age_group': age, 'payment': payment, 'base_fare_krw': f['base_fare_krw'] if f else None, 'base_fare_status': 'mapped_by_official_route_type' if f else 'unresolved', 'base_fare_effective_from': f['effective_from'] if f else None, 'single_trip_charging_mode': mode, 'standard_single_trip_fare_krw': f['base_fare_krw'] if f and mode == 'base_fare_only' else None, 'journey_total_fare_krw': None, 'route_type_snapshot_date': '2026-11-25', 'fare_table_checked_date': '2026-11-28', 'fare_source_url': f['source_url'] if f else None, 'route_type_source': 'data/followup/service/manse_route_registry_20261125/gbis_manse_route_registry.source.jsonl'})
    with (HERE / 'route_base_fare_crosswalk.csv').open('w', encoding='utf-8-sig', newline='') as stream:
        writer = csv.DictWriter(stream, fieldnames=list(output[0]))
        writer.writeheader()
        writer.writerows(output)
    rules = {
        'checked_at': '2026-11-28', 'scope': 'published_rules_not_journey_pricing',
        'transfer_eligibility': {'source_url': URLS['transfer_qa'], 'operator_source_url': URLS['hu_transport_terms'], 'requires_transport_card': True, 'same_card_required': True, 'tap_on_and_off_required': True, 'maximum_transfers': 4, 'maximum_boardings': 5, 'day_window_minutes': 30, 'night_window_minutes': 60, 'night_start_local': '21:00', 'night_end_local': '07:00', 'night_window_clock_reference': 'next_boarding_time_per_operator_terms_article_10', 'same_route_reboarding_discount': False},
        'operator_age_bands': {'source_url': URLS['hu_transport_terms'], 'article': 4, 'age_basis': 'completed_years_from_date_of_birth', 'child': {'minimum_inclusive': 6, 'maximum_exclusive': 13}, 'youth': {'minimum_inclusive': 13, 'maximum_exclusive': 19}, 'adult': {'minimum_inclusive': 19}, 'qualification_caveat': 'student-status exceptions and registered-card eligibility need separate handling'},
        'distance_rules': {'source_url': URLS['fare_examples'], 'ordinary_flat_fare_single_trip': 'base_fare_only', 'ordinary_distance_fare_single_trip_base_km': 10, 'ordinary_distance_fare_step_km': 5, 'adult_distance_step_krw': 100, 'ordinary_single_trip_adult_maximum_surcharge_krw': 700, 'ordinary_route_charging_mode_required': True, 'seat_or_express_or_village_single_trip': 'base_fare_only', 'verified_fare_distance_required': True, 'ordinary_transfer_base_km': 10, 'seat_express_circulation_transfer_base_km': 30},
        'conditional_adult_card_h404_bounds': {'lower_krw': 1650, 'upper_krw': 2350, 'conditions': ['one ordinary bus only', 'standard adult transport card', 'no early-bird or other concession', 'no transfer', 'published ordinary-bus rules apply'], 'meaning': 'pricing envelope across unresolved flat vs distance mode and fare distance, not a route fare quote'},
        'not_implemented': ['journey fare computation', 'route-specific ordinary flat vs distance fare', 'fare-distance matrix', 'early-bird discounts', 'concessions and support eligibility', 'rail and airport fares', 'conflicting cross-region youth distance-increment rules'],
    }
    qa = (HERE / 'transfer_qa.extracted.txt')
    ex = (HERE / 'fare_examples.extracted.txt')
    rules['source_documents_archived'] = {'transfer_qa': qa.exists(), 'fare_examples': ex.exists(), 'operator_terms': (HERE / 'hu_transport_terms.extracted.txt').exists()}
    if qa.exists():
        qa_text = qa.read_text(encoding='utf-8')
        assert all(term in qa_text for term in ('30분', '21시부터', '4회(5회 승차)', '동일노선'))
    if ex.exists():
        ex_text = ex.read_text(encoding='utf-8')
        assert all(term in ex_text for term in ('최대 700원', '10km', '5km', '마을버스 : 단일요금제'))
    dump('published_fare_rules.json', rules)
    assert len(routes) == len({r['route_id'] for r in routes}) == 157
    assert len(output) == 157 * 6
    assert not monetary_fields
    h404 = [r for r in output if r['route_id'] == '233000378' and r['age_group'] == 'adult' and r['payment'] == 'transport_card'][0]
    assert h404['base_fare_krw'] == 1650 and h404['single_trip_charging_mode'] == 'unknown' and h404['journey_total_fare_krw'] is None
    ready = {r['route_id'] for r in output if r['base_fare_krw'] is not None}
    fresh_h404 = json.loads((HERE / 'h404_route_detail.source.json').read_text(encoding='utf-8'))['record'] if (HERE / 'h404_route_detail.source.json').exists() else None
    if fresh_h404:
        assert str(fresh_h404['routeId']) == '233000378' and str(fresh_h404['routeTypeCd']) == '13'
    report = {'status': 'PASS', 'routes': len(routes), 'rows': len(output), 'routes_with_base_fares': len(ready), 'routes_with_conditional_standard_single_trip_fare': len({r['route_id'] for r in output if r['standard_single_trip_fare_krw'] is not None}), 'unresolved_route_ids': sorted({r['route_id'] for r in routes} - ready), 'route_type_counts': dict(Counter(r['routeTypeCd'] for r in routes)), 'gbis_route_detail_count': len(details), 'gbis_route_detail_field_counts': dict(field_counts), 'monetary_fields_found': monetary_fields, 'h404_current_route_type_verified': bool(fresh_h404), 'h404_adult_card': h404, 'inputs': [{'path': str(p.relative_to(ROOT)), 'sha256': digest(p)} for p in (REG / 'manse_route_terminal_service.csv', REG / 'gbis_manse_route_registry.source.jsonl', BASE / 'base_fares.json')], 'output_sha256': digest(HERE / 'route_base_fare_crosswalk.csv')}
    dump('validation.json', report)
    print(json.dumps({k: report[k] for k in ('status', 'routes', 'rows', 'routes_with_base_fares', 'route_type_counts', 'monetary_fields_found')}))


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--fetch', action='store_true')
    args = parser.parse_args()
    if args.fetch:
        acquire()
    build()
