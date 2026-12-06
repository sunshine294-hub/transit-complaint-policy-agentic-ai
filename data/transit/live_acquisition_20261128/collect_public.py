"""Bounded keyless GBIS source acquisition; never treats empty responses as no service."""
import argparse
import hashlib
import json
import re
import time
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urljoin

import requests

HERE = Path(__file__).resolve().parent
BASE = 'https://m.gbis.go.kr'

def fetch(url, name):
    stamp = datetime.now(timezone.utc).isoformat()
    try:
        response = requests.get(url, timeout=20)
        data = response.content
        (HERE / name).write_bytes(data)
        record = dict(url=url, collected_at=stamp, http_status=response.status_code,
                      bytes=len(data), sha256=hashlib.sha256(data).hexdigest(), file=name,
                      content_type=response.headers.get('content-type'))
        return record, response.text
    except requests.RequestException as exc:
        return dict(url=url, collected_at=stamp, error_type=type(exc).__name__), ''

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--discover', action='store_true')
    parser.add_argument('--page')
    parser.add_argument('--label', default='page')
    args = parser.parse_args()
    manifest = []
    if not re.fullmatch(r'[a-z0-9_]+', args.label):
        raise ValueError('invalid label')
    urls = [(args.page, f'{args.label}.source.html')] if args.page else [('/', 'home.source.html'),
            ('/api/routeDetail?routeId=233000378', 'h404_detail.source.json'),
            ('/api/pastArrival?routeId=233000378&stationId=201000592&staOrder=61&sDay=2026-11-27', 'h404_suwon_20261127.source.json')]
    scripts = set()
    for path, name in urls:
        record, text = fetch(BASE + path, name)
        manifest.append(record)
        if name.endswith('.html') and record.get('http_status') == 200:
            scripts.update(re.findall(r'<script[^>]+src="([^"<>]+)"', text))
        time.sleep(0.4)
    if args.discover:
        # Only the first-party scripts linked by the public page, never private assets.
        prior = [r for p in HERE.glob('*probe.json') for r in json.loads(p.read_text(encoding='utf-8'))] if args.page else []
        already = {r['url'] for r in prior if r.get('http_status') == 200}
        for index, path in enumerate(sorted(p for p in scripts if p.startswith('/_next/'))[:16]):
            if urljoin(BASE, path) in already:
                continue
            record, text = fetch(urljoin(BASE, path), f'{args.label}_chunk_{index}.source.js' if args.page else f'home_chunk_{index}.source.js')
            manifest.append(record)
            time.sleep(0.4)
    (HERE / (f'{args.label}_probe.json' if args.page else 'initial_probe.json')).write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps(manifest, ensure_ascii=False, indent=2))

if __name__ == '__main__':
    main()
