"""Collect bounded keyless public station arrival snapshots; retain no vehicle identifiers."""
import argparse
import csv
import hashlib
import json
from datetime import datetime, timezone, timedelta
from pathlib import Path

import requests

OUT = Path(__file__).resolve().parent
ROOT = OUT.parents[2]
KST = timezone(timedelta(hours=9))
ENDPOINT = 'https://m.gbis.go.kr/api/stationArrivals'


def read(path):
    with path.open(encoding='utf-8-sig', newline='') as f:
        return list(csv.DictReader(f))


def write(name, rows):
    with (OUT / name).open('w', encoding='utf-8-sig', newline='') as f:
        writer = csv.DictWriter(f, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)


def strip_identifiers(value):
    if isinstance(value, dict):
        return {k: strip_identifiers(v) for k, v in value.items()
                if not any(word in k.lower() for word in ('plateno', 'vehid', 'vehicleid', 'vehicleno'))}
    return [strip_identifiers(v) for v in value] if isinstance(value, list) else value


def count(value):
    if isinstance(value, bool) or value is None or str(value).strip() == '':
        return None
    try:
        num = float(value)
        return int(num) if num >= 0 and num.is_integer() else None
    except (ValueError, TypeError, OverflowError):
        return None


def prepare_targets():
    registry = ROOT / 'data/followup/service/manse_route_registry_20261125'
    metadata = {r['route_id']: r for r in read(registry / 'manse_route_terminal_service.csv')}
    stops = read(registry / 'manse_route_stations.csv')
    ids = sorted({r['route_id'] for r in read(ROOT / 'data/transit/capacity_alternatives_20261128/archived_remaining_seats.csv')})
    targets = []
    for rid in ids:
        candidates = [r for r in stops if r['route_id'] == rid and r['mansegu_candidate_stop'] == '1' and r['explicit_nonboarding_label'] == '0']
        assert candidates and metadata[rid]['routeTypeCd'] == '11'
        # A middle district stop on the outward half; selection is independent of current seat values.
        outward = [r for r in candidates if int(r['stationSeq']) < int(r['turnSeq'])]
        ordered = sorted(outward or candidates, key=lambda r: int(r['stationSeq']))
        selected = ordered[len(ordered) // 2]
        targets.append(dict(route_id=rid, route_name=metadata[rid]['routeName'], route_type='11',
                            station_id=selected['stationId'], station_name=selected['stationName'],
                            catalog_stop_sequence=selected['stationSeq'], turn_sequence=selected['turnSeq'],
                            scope='district_stop_for_seat_route'))
    for rid in ids:
        inward = [r for r in stops if r['route_id'] == rid and r['mansegu_candidate_stop'] == '1' and r['explicit_nonboarding_label'] == '0' and int(r['stationSeq']) > int(r['turnSeq'])]
        if inward:
            selected = sorted(inward, key=lambda r: int(r['stationSeq']))[len(inward) // 2]
            targets.append(dict(route_id=rid, route_name=metadata[rid]['routeName'], route_type='11', station_id=selected['stationId'], station_name=selected['stationName'], catalog_stop_sequence=selected['stationSeq'], turn_sequence=selected['turnSeq'], scope='district_opposite_direction_seat_route'))
    for seq in ('1', '28', '95'):
        selected = next(r for r in stops if r['route_id'] == '233000378' and r['stationSeq'] == seq)
        targets.append(dict(route_id='233000378', route_name='H404', route_type='13',
                            station_id=selected['stationId'], station_name=selected['stationName'],
                            catalog_stop_sequence=seq, turn_sequence=selected['turnSeq'],
                            scope='H404_major_stop_may_be_outside_district'))
    write('targets.csv', targets)
    return targets


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--round', type=int, choices=(1, 2), required=True)
    parser.add_argument('--limit', type=int, default=40)
    args = parser.parse_args()
    targets = prepare_targets()
    log_path = OUT / 'query_log.jsonl'
    logs = [json.loads(line) for line in log_path.open(encoding='utf-8')] if log_path.exists() else []
    assert len(logs) <= 40
    done = {(r['round'], r['station_id']) for r in logs}
    station_ids = list(dict.fromkeys(t['station_id'] for t in targets))
    if args.round == 2:
        quality = {}
        for log in logs:
            if not log.get('sanitized_source'):
                continue
            previous_body = json.loads((OUT / log['sanitized_source']).read_text(encoding='utf-8'))
            previous_items = (previous_body.get('response', {}).get('msgBody') or {}).get('busArrivalList') or []
            previous_items = [previous_items] if isinstance(previous_items, dict) else previous_items
            quality[log['station_id']] = sum(count(item.get('remainSeatCnt' + str(i))) is not None and count(item.get('predictTime' + str(i))) is not None and count(item.get('routeTypeCd')) in (11, 12, 14, 16, 17, 21, 22) for item in previous_items for i in (1, 2))
        h404_stations = {t['station_id'] for t in targets if t['route_id'] == '233000378'}
        station_ids.sort(key=lambda station: (station not in h404_stations, -quality.get(station, 0)))
    session = requests.Session()
    attempts = 0
    for station in station_ids:
        if (args.round, station) in done:
            continue
        if attempts >= args.limit or len(logs) >= 40:
            break
        previous = [r for r in logs if r['station_id'] == station]
        if previous:
            elapsed = (datetime.now(KST) - datetime.fromisoformat(previous[-1]['requested_at_kst'])).total_seconds()
            if elapsed < 60:
                raise RuntimeError('second round requires 60 seconds per station')
        requested = datetime.now(KST).isoformat()
        url = ENDPOINT + '?stationId=' + station
        record = dict(round=args.round, station_id=station, requested_at_kst=requested, url=url)
        attempts += 1
        try:
            response = session.get(url, timeout=20)
            record.update(http_status=response.status_code, response_at_kst=datetime.now(KST).isoformat(),
                          http_date=response.headers.get('Date', ''))
            if response.status_code in (401, 403, 429):
                record['status'] = 'stop_access_or_rate_restriction'
            elif response.status_code != 200:
                record['status'] = 'http_error'
            else:
                body = strip_identifiers(response.json())
                raw_name = f'round{args.round}_station{station}.sanitized.json'
                raw = json.dumps(body, ensure_ascii=False, indent=2).encode('utf-8')
                (OUT / raw_name).write_bytes(raw)
                header = body.get('response', {}).get('msgHeader') or {}
                record.update(status='received', provider_result_code=header.get('resultCode', ''),
                              provider_query_time=header.get('queryTime', ''), sanitized_source=raw_name,
                              sanitized_sha256=hashlib.sha256(raw).hexdigest())
        except requests.RequestException as error:
            record.update(status='network_error', error_type=type(error).__name__, response_at_kst=datetime.now(KST).isoformat())
        except ValueError:
            record.update(status='invalid_json', response_at_kst=datetime.now(KST).isoformat())
        with log_path.open('a', encoding='utf-8') as f:
            f.write(json.dumps(record, ensure_ascii=False) + '\n')
        logs.append(record)
        print(json.dumps({k: record.get(k) for k in ('round', 'station_id', 'status', 'http_status', 'provider_result_code')}, ensure_ascii=True), flush=True)
        if record['status'] == 'stop_access_or_rate_restriction':
            break
    export(targets, logs)


def export(targets, logs):
    rows, coverage, extras = [], [], []
    for log in logs:
        body = json.loads((OUT / log['sanitized_source']).read_text(encoding='utf-8')) if log.get('sanitized_source') else {}
        items = (body.get('response', {}).get('msgBody') or {}).get('busArrivalList') or []
        items = [items] if isinstance(items, dict) else items
        planned_ids = {t['route_id'] for t in targets if t['station_id'] == log['station_id']}
        for item in items:
            if str(item.get('routeId')) in planned_ids:
                continue
            for index in (1, 2):
                reported_seat = count(item.get('remainSeatCnt' + str(index)))
                prediction_present = count(item.get('predictTime' + str(index))) is not None
                seat_supported = count(item.get('routeTypeCd')) in (11, 12, 14, 16, 17, 21, 22)
                seat = reported_seat if prediction_present and seat_supported else None
                crowd = item.get('crowded' + str(index))
                density = item.get('density' + str(index))
                category = count(crowd if crowd not in (None, '') else density)
                category = category if category in (1, 2, 3, 4) and prediction_present and count(item.get('routeTypeCd')) in (13, 15, 23) else None
                if seat is None and category is None:
                    continue
                extras.append(dict(round=log['round'], station_id=log['station_id'], provider_stop_sequence=item.get('staOrder', ''),
                                   route_id=item.get('routeId', ''), route_name=item.get('routeName', ''), route_type=item.get('routeTypeCd', ''),
                                   destination_name=item.get('routeDestName', ''), candidate_index=index,
                                   reported_remaining_seats='' if reported_seat is None else reported_seat, prediction_present=int(prediction_present), seat_type_supported=int(seat_supported), remaining_seats='' if seat is None else seat, crowding_category='' if category is None else category,
                                   predict_minutes=item.get('predictTime' + str(index), ''), service_flag=item.get('flag', ''),
                                   provider_query_time=log.get('provider_query_time', ''), requested_at_kst=log['requested_at_kst'],
                                   response_at_kst=log['response_at_kst'], sanitized_source=log.get('sanitized_source', ''),
                                   scope='extra_non_target_route_provider_snapshot'))
        for target in [t for t in targets if t['station_id'] == log['station_id']]:
            matches = [v for v in items if str(v.get('routeId')) == target['route_id']]
            coverage.append(dict(target, round=log['round'], requested_at_kst=log['requested_at_kst'],
                                 provider_query_time=log.get('provider_query_time', ''),
                                 status=log['status'], matched_route_items=len(matches)))
            for item in matches:
                for index in (1, 2):
                    raw_seat = item.get('remainSeatCnt' + str(index))
                    reported_seat = count(raw_seat)
                    prediction_present = count(item.get('predictTime' + str(index))) is not None
                    seat_supported = count(item.get('routeTypeCd')) in (11, 12, 14, 16, 17, 21, 22)
                    seat = reported_seat if prediction_present and seat_supported else None
                    crowd = item.get('crowded' + str(index))
                    density = item.get('density' + str(index))
                    category = count(crowd if crowd not in (None, '') else density)
                    category = category if category in (1, 2, 3, 4) and prediction_present and count(item.get('routeTypeCd')) in (13, 15, 23) else None
                    rows.append(dict(target, round=log['round'], candidate_index=index,
                                     requested_at_kst=log['requested_at_kst'], response_at_kst=log['response_at_kst'],
                                     provider_query_time=log.get('provider_query_time', ''), http_date=log.get('http_date', ''),
                                     provider_stop_sequence=item.get('staOrder', ''), destination_id=item.get('routeDestId', ''),
                                     destination_name=item.get('routeDestName', ''), service_flag=item.get('flag', ''),
                                     remaining_seats_raw='' if raw_seat is None else raw_seat,
                                     reported_remaining_seats='' if reported_seat is None else reported_seat, prediction_present=int(prediction_present), seat_type_supported=int(seat_supported),
                                     remaining_seats='' if seat is None else seat,
                                     seat_status='current_candidate_reported_integer' if seat is not None else 'unsupported_route_type' if not seat_supported else 'no_current_candidate_prediction' if not prediction_present else 'unknown',
                                     crowded_raw='' if crowd is None else crowd, density_raw='' if density is None else density,
                                     crowding_category='' if category is None else category,
                                     predict_minutes=item.get('predictTime' + str(index), ''),
                                     predict_seconds=item.get('remain' + str(index) + 'Sec', item.get('predictTimeSec' + str(index), '')),
                                     stops_away=item.get('locationNo' + str(index), ''), sanitized_source=log.get('sanitized_source', ''),
                                     measurement_scope='provider_reported_current_snapshot_not_independent_field_observation'))
    if rows:
        write('current_capacity.csv', rows)
    if coverage:
        write('target_query_coverage.csv', coverage)
    if extras:
        write('extra_non_target_capacity.csv', extras)
    valid = [r for r in rows if r['remaining_seats'] != '']
    result = dict(status='PASS' if valid else 'NO_VALID_NUMERIC_SEAT_YET', query_attempts=len(logs),
                  target_routes=len({t['route_id'] for t in targets}), target_points=len(targets),
                  valid_numeric_seat_rows=len(valid), reported_zero_seat_rows=sum(r['remaining_seats'] == 0 for r in valid),
                  valid_numeric_seat_routes=len({r['route_id'] for r in valid}),
                  h404_crowding_rows=sum(r['route_id'] == '233000378' and r['crowding_category'] != '' for r in rows),
                  extra_non_target_valid_rows=len(extras), extra_non_target_numeric_seats=sum(r['remaining_seats'] != '' for r in extras), actual_queue_observations=0, independent_field_observations=0)
    (OUT / 'verification.json').write_text(json.dumps(result, indent=2), encoding='utf-8')
    print(json.dumps(result), flush=True)


if __name__ == '__main__':
    main()
