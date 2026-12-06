"""Audit public, unauthenticated queue-count sources without inventing measurements."""
import argparse
import csv
import hashlib
import json
import math
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
from urllib.request import Request, urlopen
from bs4 import BeautifulSoup

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
SOURCES = {
    'hwaseong_cctv_list': 'https://its.hscity.go.kr/v1/hsits/cctvs',
    'gbis_arrival_manual': 'https://www.gbis.go.kr/gbis2014/publicService.action?cmd=mBusArrival',
    'hwaseong_smart_shelter_council': 'https://council.hscity.go.kr/cnts/mnt/mntsViewer.php?mode=spkr1&schSn=7694&spkrCd=MBR1033',
    'suwon_smart_stop_press': 'https://www.suwon.go.kr/web/board/BD_board.view.do?bbsCd=1043&seq=20210304172538517',
    'suwon_yeonmu_stop_press': 'https://www.suwon.go.kr/web/board/BD_board.view.do?bbsCd=1043&seq=20221103173053853',
    'hwaseong_bit_catalog': 'https://www.data.go.kr/data/15041970/fileData.do',
    'waiting_passenger_vendor_description': 'https://home.smart-way.co.kr/sub/sub2_11.php',
}


def dump(name, value):
    (HERE / name).write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def fetch():
    logs = []
    for name, url in SOURCES.items():
        row = {'source': name, 'url': url, 'requested_at_utc': datetime.now(timezone.utc).isoformat()}
        extension = 'json' if name == 'hwaseong_cctv_list' else 'html'
        path = HERE / (name + '.source.' + extension)
        try:
            with urlopen(Request(url, headers={'User-Agent': 'Mozilla/5.0', 'Accept': 'application/json,text/html'}), timeout=20) as response:
                blob = response.read()
                row.update(http_status=response.status, bytes=len(blob), content_type=response.headers.get('content-type'), fetched_at_utc=datetime.now(timezone.utc).isoformat())
                if name == 'hwaseong_cctv_list':
                    payload = json.loads(blob)
                    if not isinstance(payload, list):
                        raise ValueError('unexpected_json_shape')
                path.write_bytes(blob)
                row.update(status='downloaded', file=path.name, sha256=sha(path))
        except Exception as error:
            row.update(status='failed', error_type=type(error).__name__, http_status=getattr(error, 'code', row.get('http_status')))
        logs.append(row)
    dump('acquisition.json', logs)
    print(json.dumps([{k: r.get(k) for k in ('source', 'status', 'http_status', 'bytes')} for r in logs]))


def distance_m(x1, y1, x2, y2):
    r = math.pi / 180
    a = math.sin((y2-y1)*r/2)**2 + math.cos(y1*r)*math.cos(y2*r)*math.sin((x2-x1)*r/2)**2
    return 6371000 * 2 * math.atan2(math.sqrt(a), math.sqrt(1-a))


def build():
    for path in HERE.glob('*.source.html'):
        soup = BeautifulSoup(path.read_bytes(), 'html.parser')
        for element in soup(['script', 'style']):
            element.decompose()
        for element in soup.find_all('img'):
            if element.get('alt'):
                element.replace_with(element['alt'])
        (HERE / path.name.replace('.source.html', '.extracted.txt')).write_text(soup.get_text('\n', strip=True), encoding='utf-8')
    cameras_path = HERE / 'hwaseong_cctv_list.source.json'
    cameras = json.loads(cameras_path.read_text(encoding='utf-8')) if cameras_path.exists() else []
    fields = sorted({k for camera in cameras for k in camera})
    queue_fields = [key for key in fields if any(word in key.lower() for word in ('people', 'person', 'passenger', 'queue', 'waiting'))]
    fresh_time_fields = [key for key in fields if any(word in key.lower() for word in ('time', 'timestamp', 'updated', 'date'))]
    stops_path = ROOT / 'data/followup/service/manse_route_registry_20261125/manse_route_stations.csv'
    stops = [r for r in csv.DictReader(stops_path.open(encoding='utf-8-sig')) if r['route_id'] == '233000378']
    nearest = []
    for stop in stops:
        x, y = stop.get('x'), stop.get('y')
        if not x or not y or not cameras:
            continue
        selected = min(cameras, key=lambda c: distance_m(float(x), float(y), float(c['gisPosx']), float(c['gisPosy'])))
        nearest.append({'route_id': '233000378', 'station_id': stop.get('stationId'), 'station_sequence': stop.get('stationSeq'), 'station_name': stop.get('stationName'), 'station_x': x, 'station_y': y, 'nearest_cctv_id': selected['cctvId'], 'nearest_cctv_location': selected['facLocation'], 'straight_line_distance_m': round(distance_m(float(x), float(y), float(selected['gisPosx']), float(selected['gisPosy'])), 1), 'visibility_verified': False, 'stop_direction_roi_verified': False, 'waiting_people': None, 'measurement_timestamp': None})
    if nearest:
        with (HERE / 'h404_nearest_public_traffic_camera.csv').open('w', encoding='utf-8-sig', newline='') as stream:
            writer = csv.DictWriter(stream, fieldnames=list(nearest[0]))
            writer.writeheader()
            writer.writerows(nearest)
    report = {'checked_date': '2026-11-28', 'current_queue_measurements_acquired': 0, 'status': 'no_verified_current_queue_source', 'public_traffic_camera_records': len(cameras), 'public_camera_schema_fields': fields, 'queue_count_schema_fields': queue_fields, 'camera_measurement_timestamp_fields': fresh_time_fields, 'h404_route_stop_sequence_rows': len(stops), 'nearest_camera_candidates': len(nearest), 'camera_nearby_does_not_prove_visibility': True, 'sensor_occupancy_not_route_specific_queue': True, 'waiting_people': None, 'measurement_timestamp': None, 'direction': None, 'inputs': [{'path': str(p.relative_to(ROOT)), 'sha256': sha(p)} for p in [stops_path] + ([cameras_path] if cameras_path.exists() else [])]}
    assert not queue_fields
    assert report['current_queue_measurements_acquired'] == 0 and report['waiting_people'] is None
    if cameras:
        camera61 = next(c for c in cameras if c['cctvId'] == 61)
        assert '\ubd81\uc591\uad50\ucc28\ub85c' in camera61['facLocation']
        assert next(r for r in nearest if r['station_sequence'] == '96')['station_name'] == '\ubd81\uc591\uad50\ucc28\ub85c'
    review_path = HERE / 'stream_identity_review.json'
    if review_path.exists():
        reviews = json.loads(review_path.read_text(encoding='utf-8'))['reviews']
        report.update(stream_identity_review_file=review_path.name, catalog_stream_location_mismatch_cctv_ids=[r['public_catalog_cctv_id'] for r in reviews if r['label_match'] is False], collector_garbled_console_reading_corrected=any(r.get('collector_misreading_corrected') for r in reviews), verified_current_queue_values=[])
    dump('validation.json', report)
    print(json.dumps({k: report[k] for k in ('status', 'current_queue_measurements_acquired', 'public_traffic_camera_records', 'queue_count_schema_fields', 'h404_route_stop_sequence_rows', 'nearest_camera_candidates')}))


def probe_streams():
    """Check two official, nearby camera manifests; no people-count inference."""
    cameras = json.loads((HERE / 'hwaseong_cctv_list.source.json').read_text(encoding='utf-8'))
    candidates = list(csv.DictReader((HERE / 'h404_nearest_public_traffic_camera.csv').open(encoding='utf-8-sig')))
    samples = []
    for sequence in ('20', '96'):
        row = next(r for r in candidates if r['station_sequence'] == sequence)
        camera = next(c for c in cameras if str(c['cctvId']) == row['nearest_cctv_id'])
        url = camera['hlsAddrHp']
        result = {'station_id': row['station_id'], 'station_sequence': sequence, 'station_name': row['station_name'], 'camera_id': camera['cctvId'], 'straight_line_distance_m': float(row['straight_line_distance_m']), 'url': url, 'requested_at_utc': datetime.now(timezone.utc).isoformat(), 'waiting_people': None, 'direction_roi_verified': False}
        try:
            with urlopen(Request(url, headers={'User-Agent': 'Mozilla/5.0'}), timeout=12) as response:
                blob = response.read(128000)
                result.update(http_status=response.status, bytes=len(blob), response_is_hls_manifest=blob.lstrip().startswith(b'#EXTM3U'))
                path = HERE / f'camera_{camera["cctvId"]}.manifest.source'
                path.write_bytes(blob)
                result.update(status='manifest_received', file=path.name, sha256=sha(path))
        except Exception as error:
            result.update(status='failed', error_type=type(error).__name__, http_status=getattr(error, 'code', None))
        samples.append(result)
    dump('stream_probe.json', samples)
    print(json.dumps([{k: r.get(k) for k in ('station_sequence', 'camera_id', 'status', 'http_status', 'response_is_hls_manifest', 'error_type')} for r in samples]))


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--fetch', action='store_true')
    parser.add_argument('--probe-streams', action='store_true')
    args = parser.parse_args()
    if args.fetch:
        fetch()
    build()
    if args.probe_streams:
        probe_streams()
