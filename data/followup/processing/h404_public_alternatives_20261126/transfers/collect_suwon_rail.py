"""Retrieve the public rail archive used to check H404 connection windows."""

import json
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timedelta, timezone
from pathlib import Path

import requests


HERE = Path(__file__).resolve().parent
URL = 'https://sma-subway-research-platform.onrender.com/api/archive'
KST = timezone(timedelta(hours=9))
DATES = ('2026-11-14', '2026-11-21')
LINES = {'1호선': {'수원', '화서', '세류'}, '수인분당선': {'수원', '매교', '고색'}}
LIMIT = 10000


def fetch(task):
    day, minute = task
    start = datetime.fromisoformat(day) + timedelta(minutes=minute)
    end = start + timedelta(minutes=15, seconds=-1)
    params = dict(start=start.isoformat(sep=' '), end=end.isoformat(sep=' '), limit=LIMIT)
    response = requests.get(URL, params=params, timeout=20)
    response.raise_for_status()
    payload = response.json()
    rows = payload['data']
    if len(rows) != payload['count'] or len(rows) >= LIMIT:
        raise ValueError(f'History request may be incomplete: {task}, {len(rows)}')
    for row in rows:
        stamp = datetime.fromisoformat(row['collected_at'])
        if not start <= stamp <= end:
            raise ValueError(f'Unexpected sample time: {task}')
    snapshots = sorted({row['collected_at'] for row in rows})
    selected = [row for row in rows if row['statnNm'] in LINES.get(row['subwayNm'], ())]
    return dict(url=response.url, http_status=response.status_code, retrieved_kst=datetime.now(KST).isoformat(),
                day=day, start_minute=minute, archive_rows=len(rows), snapshot_times_kst=snapshots, rows=selected)


def main():
    path = HERE / 'rail_suwon_area_snapshots.source.jsonl'
    tasks = [(day, minute) for day in DATES for minute in range(8 * 60 + 15, 9 * 60 + 45, 15)]
    retained = {}
    if path.exists():
        for line in path.read_text(encoding='utf-8').splitlines():
            row = json.loads(line)
            retained[row['day'], row['start_minute']] = row
    pending = [task for task in tasks if task not in retained or not retained[task]['archive_rows']]
    with path.open('a', encoding='utf-8', newline='\n') as output, ThreadPoolExecutor(2) as executor:
        futures = {executor.submit(fetch, task): task for task in pending}
        for future in as_completed(futures):
            day, minute = futures[future]
            try:
                row = future.result()
            except (requests.RequestException, ValueError, KeyError) as error:
                row = dict(day=day, start_minute=minute, archive_rows=0, rows=[], error=str(error))
            output.write(json.dumps(row, ensure_ascii=False) + '\n')
            output.flush()
            print(day, minute, row['archive_rows'], len(row['rows']), row.get('error', ''), flush=True)


if __name__ == '__main__':
    main()
