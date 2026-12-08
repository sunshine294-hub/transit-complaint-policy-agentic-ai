"""Build stop-hour observations from the team's original metropolitan bus CSVs.

Each source is read once, incrementally, while its SHA-256 is calculated.
No direction, stop sequence, occupancy or capacity is inferred.
"""
from __future__ import annotations

import argparse
import calendar
import csv
import hashlib
import json
import math
from collections import Counter
from datetime import date, datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
HEADER = ['운행일자', '시간대', '운행업체명', '노선번호', '정류소아이디',
          '지역구분명', '정류소번호', '정류소명', '승차인원합계', '하차인원합계', '운행노선수']
DAYS = ['weekday', 'saturday', 'sunday']
ROW_FIELDS = ['dayIndex', 'hour', 'boardTotal', 'alightTotal', 'recordedDays',
              'calendarDays', 'boardCalendarAverage', 'alightCalendarAverage',
              'boardRecordedDayAverage', 'alightRecordedDayAverage']
LEGACY_EXCLUDED = {'20251225'}
VERSION = '2026-12-07.raw-ridership-v1'


def day_index(value: str) -> int:
    weekday = date.fromisoformat(f'{value[:4]}-{value[4:6]}-{value[6:]}').weekday()
    return 0 if weekday < 5 else weekday - 4


def calendar_counts(month: str, excluded: set[str] | None = None) -> list[int]:
    year, mon = map(int, month.split('-'))
    counts = [0, 0, 0]
    for day in range(1, calendar.monthrange(year, mon)[1] + 1):
        value = f'{year:04}{mon:02}{day:02}'
        if value not in (excluded or set()):
            counts[day_index(value)] += 1
    return counts


def aggregate_row(groups, row, day, hour, board, alight):
    value, _, company, route, sid, _, ars, name, *_ = row
    entry = groups.setdefault((route, sid), {
        'ars': set(), 'names': set(), 'operators': set(), 'hours': {}})
    entry['ars'].add(ars)
    entry['names'].add(name)
    entry['operators'].add(company)
    point = entry['hours'].setdefault((day, hour), [0, 0, set()])
    point[0] += board
    point[1] += alight
    point[2].add(value)


def pack_groups(groups, denominators):
    result = {}
    for (route, sid), entry in sorted(groups.items()):
        rows = []
        for (day, hour), (board, alight, observed) in sorted(entry['hours'].items()):
            count = len(observed)
            total_days = denominators[day]
            if not count or not total_days:
                raise ValueError('A retained point must have observed and calendar days.')
            rows.append([day, hour, board, alight, count, total_days,
                         round(board / total_days, 6), round(alight / total_days, 6),
                         round(board / count, 6), round(alight / count, 6)])
        ars = sorted(entry['ars'])
        result[f'{route}|{sid}'] = {
            'route': route, 'stationId': sid, 'ars': ars[0] if len(ars) == 1 else None,
            'arsValues': ars, 'names': sorted(entry['names']),
            'operators': sorted(entry['operators']), 'rows': rows}
    return result


def process_source(source: Path, routes: set[str], month: str):
    digest = hashlib.sha256()
    counts, hours, target_hours, dates = Counter(), Counter(), Counter(), Counter()
    groups, legacy_groups, exact_keys, combined_keys = {}, {}, set(), set()
    day_cache = {}

    def decoded_lines():
        with source.open('rb') as stream:
            for index, raw_line in enumerate(stream):
                digest.update(raw_line)
                yield raw_line.decode('utf-8-sig' if index == 0 else 'utf-8')

    reader = csv.reader(decoded_lines(), delimiter='|')
    if next(reader, None) != HEADER:
        raise ValueError(f'Unexpected source header: {source.name}')
    expected_prefix = month.replace('-', '')
    for number, row in enumerate(reader, 2):
        counts['rows'] += 1
        if len(row) != len(HEADER):
            raise ValueError(f'{source.name}:{number}: expected 11 fields')
        value, raw_hour, company, route, sid, _, ars, name, raw_board, raw_alight, _ = row
        if len(value) != 8 or not value.isdigit() or not value.startswith(expected_prefix):
            raise ValueError(f'{source.name}:{number}: invalid or unexpected source date')
        if not raw_hour.isdigit() or not 0 <= int(raw_hour) < 48:
            raise ValueError(f'{source.name}:{number}: invalid service-day hour')
        hour = int(raw_hour)
        dates[value] += 1
        hours[hour] += 1
        if route not in routes:
            continue
        counts['targetRows'] += 1
        target_hours[hour] += 1
        if not sid.isdigit() or len(sid) != 9 or not company or not name:
            raise ValueError(f'{source.name}:{number}: missing target identity')
        if not raw_board.isdigit() or not raw_alight.isdigit():
            raise ValueError(f'{source.name}:{number}: missing or invalid target passenger count')
        board, alight = int(raw_board), int(raw_alight)
        counts['explicitZeroZeroTargetRows'] += board == 0 and alight == 0
        full_key = (value, hour, route, sid, company)
        if full_key in exact_keys:
            raise ValueError(f'{source.name}:{number}: duplicate target observation {full_key}')
        exact_keys.add(full_key)
        combined_key = full_key[:-1]
        if combined_key in combined_keys:
            counts['crossOperatorOverlappingRows'] += 1
        combined_keys.add(combined_key)
        if value not in day_cache:
            day_cache[value] = day_index(value)
        day = day_cache[value]
        aggregate_row(groups, row, day, hour, board, alight)
        if month == '2025-12' and value not in LEGACY_EXCLUDED:
            aggregate_row(legacy_groups, row, day, hour, board, alight)

    year, mon = map(int, month.split('-'))
    expected_dates = {f'{year:04}{mon:02}{d:02}' for d in range(1, calendar.monthrange(year, mon)[1] + 1)}
    if set(dates) != expected_dates:
        raise ValueError(f'{source.name}: source does not cover every expected date')
    calendar_days = calendar_counts(month)
    packed = pack_groups(groups, calendar_days)
    source_meta = {
        'path': source.relative_to(ROOT).as_posix() if source.is_relative_to(ROOT) else str(source),
        'bytes': source.stat().st_size, 'sha256': digest.hexdigest(),
        'dateRange': [min(dates), max(dates)], 'sourceDateCount': len(dates),
        'sourceRowsByDate': dict(sorted(dates.items())),
        'hours': {str(k): v for k, v in sorted(hours.items())},
        'targetHours': {str(k): v for k, v in sorted(target_hours.items())},
        **dict(counts), 'duplicateTargetKeys': 0, 'invalidTargetCounts': 0,
        'targetRouteNames': sorted({r for r, _ in groups}),
        'ambiguousOperatorSeries': [key for key, e in packed.items() if len(e['operators']) > 1],
        'seriesCount': len(packed), 'pointCount': sum(len(e['rows']) for e in packed.values())}
    actual = {'dateRange': source_meta['dateRange'], 'calendarDays': calendar_days,
              'observedDates': sorted(dates), 'weekdayDefinition': '운행일자의 달력 요일. 공휴일도 해당 달력 요일에 포함합니다.',
              'series': packed}
    legacy = None
    if month == '2025-12':
        denominators = calendar_counts(month, LEGACY_EXCLUDED)
        legacy = {'dateRange': source_meta['dateRange'], 'excludedDates': sorted(LEGACY_EXCLUDED),
                  'calendarDays': denominators,
                  'weekdayDefinition': '기존 팀 요약과 비교하기 위해 2025-12-25를 모든 요일 집계에서 제외합니다. 평일22·토4·일4일입니다.',
                  'series': pack_groups(legacy_groups, denominators)}
    return actual, legacy, source_meta


def build(sources: dict[str, Path], routes: set[str]):
    months, legacy, source_meta = {}, None, []
    for month, source in sorted(sources.items()):
        actual, compatible, meta = process_source(source, routes, month)
        months[month] = actual
        if compatible is not None:
            legacy = compatible
        source_meta.append(meta)
        print(json.dumps({'month': month, 'rows': meta['rows'], 'targetRows': meta['targetRows'],
                          'series': meta['seriesCount'], 'points': meta['pointCount']}, ensure_ascii=True), flush=True)
    return {
        'schemaVersion': 1, 'days': DAYS, 'rowFields': ROW_FIELDS, 'months': months,
        'legacyDecember': legacy,
        'meta': {
            'builderVersion': VERSION, 'builtAt': datetime.now(timezone.utc).isoformat(),
            'sources': source_meta, 'targetRouteNames': sorted(routes),
            'identity': '원본 노선번호와 9자리 정류소아이디. 방향·경유순번·노선ID를 추정하지 않습니다.',
            'hourDefinition': '원본 운행일자와 시간대를 유지합니다. 24~27시는 해당 운행일 기준 익일00~03시이며 달력 요일을 임의 변경하지 않습니다.',
            'weekdayDefinition': 'months는 운행일 달력요일 기준, legacyDecember는 12월25일 제외 기준입니다.',
            'defaultAverage': 'boardRecordedDayAverage / alightRecordedDayAverage',
            'units': {'totals': '명/월·요일유형·시간대의 기록 합계', 'recordedDayAverage': '명/기록일', 'calendarAverage': '명/대상 달력일'},
            'notes': [
                '기록일 평균은 원본 기록이 있는 날짜로만 나눈 값입니다. 무기록 날짜의 실제 수요를 뜻하지 않습니다.',
                '달력일 평균은 무기록 날짜를 0으로 놓은 산술값입니다. 명시적인 0 관측이나 검증된 일평균으로 해석하지 마세요.',
                '원본 행이 없는 노선·정류장·요일·시간은 rows에 만들지 않습니다. 빈 값은 0이 아닙니다.',
                '원본 운행노선수는 공급 차량대수·출발횟수·좌석 수로 사용하지 않습니다.',
                '승하차 인원은 실제 잔여석·차내 재차인원·미탑승 인원·대체 수용률이 아닙니다.',
                '여러 운행업체가 같은 노선·정류장에 있으면 operators를 확인해야 합니다. 동명이노선을 임의로 원장에 연결하지 마세요.',
                '기록이 있는 날짜 수는 원본 행의 존재를 세며, 운행일 전체 조회 성공이나 운행 횟수를 세지 않습니다.']}
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source-dir', type=Path, default=ROOT/'teams')
    parser.add_argument('--output', type=Path, default=ROOT/'vulnerability_map/output/metro_ridership.js')
    parser.add_argument('--metadata', type=Path, default=ROOT/'vulnerability_map/output/metro_ridership_metadata.json')
    args = parser.parse_args()
    ui = ROOT/'data/team_manse_20261205/raw/ui_20261207/01_stop_hour_diagnosis.csv'
    with ui.open(encoding='utf-8-sig', newline='') as stream:
        routes = {r['route'] for r in csv.DictReader(stream)}
    if len(routes) != 12:
        raise ValueError('Expected the 12 team metropolitan route names.')
    sources = {}
    for suffix, month in [('2510', '2025-10'), ('2512', '2025-12')]:
        candidates = [p for p in args.source_dir.glob('*.csv') if suffix in p.name]
        if len(candidates) != 1:
            raise ValueError(f'Expected one original source containing {suffix}, found {len(candidates)}')
        sources[month] = candidates[0]
    result = build(sources, routes)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.metadata.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text('// Generated by data/team_manse_20261205/build_raw_ridership.py\nwindow.MANSE_METRO_RIDERSHIP = '+json.dumps(result,ensure_ascii=False,separators=(',',':'))+';\n', encoding='utf-8')
    args.metadata.write_text(json.dumps({'schemaVersion': 1, 'rowFields': ROW_FIELDS, **result['meta']},ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    print(json.dumps({'output': str(args.output), 'bytes': args.output.stat().st_size, 'metadata': str(args.metadata)}, ensure_ascii=True))


if __name__ == '__main__':
    main()
