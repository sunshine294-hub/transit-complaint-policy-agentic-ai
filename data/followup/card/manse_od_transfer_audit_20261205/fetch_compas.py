"""Use official public dataset-info GET and advertised archive-download GET."""
from pathlib import Path
import hashlib, json
from datetime import datetime, timezone
import requests

ROOT = Path(__file__).resolve().parent
PRIVATE = ROOT.parents[2] / 'private' / 'manse_od_transfer_audit_20261205'
INFO = 'https://compas.lh.or.kr/subj/past/selectDatasetInfo?subjNo=SBJ_1910_001'
DOWNLOAD = 'https://compas.lh.or.kr/past/datasetDownload/SBJ_1910_001'

def main():
    report = dict(checked_utc=datetime.now(timezone.utc).isoformat())
    r = requests.get(INFO, timeout=45)
    (ROOT / 'compas_dataset_info.json').write_bytes(r.content)
    report['info'] = dict(url=INFO, status=r.status_code, bytes=len(r.content), sha256=hashlib.sha256(r.content).hexdigest())
    data = r.json()
    report['info']['keys'] = list(data)
    report['files'] = [dict(name=item.get('srcFileNm'), number=item.get('fileNo'), public=item.get('openYn'), size=item.get('fileSize')) for item in data.get('fileList', [])]
    with requests.get(DOWNLOAD, timeout=(30,90), stream=True) as response:
        report['download'] = dict(url=DOWNLOAD, final_url=response.url, status=response.status_code,
                                  content_type=response.headers.get('Content-Type'), content_disposition=response.headers.get('Content-Disposition'))
        is_archive = 'zip' in response.headers.get('Content-Type', '').lower() or '.zip' in response.headers.get('Content-Disposition', '').lower()
        if response.status_code == 200 and is_archive:
            PRIVATE.mkdir(parents=True, exist_ok=True)
            path = PRIVATE / 'COMPAS_SBJ_1910_001_original.zip'
            size, digest = 0, hashlib.sha256()
            with path.open('wb') as output:
                for block in response.iter_content(4*1024**2):
                    size += len(block)
                    if size > 1_000_000_000:
                        raise RuntimeError('Advertised archive exceeds one GB budget')
                    output.write(block)
                    digest.update(block)
            report['download'].update(saved_private=True, bytes=size, sha256=digest.hexdigest())
        else:
            # Login or notice HTML contains no microdata; no authentication attempted.
            body = response.content
            (ROOT / 'compas_download_response.source').write_bytes(body)
            report['download'].update(saved_private=False, bytes=len(body), sha256=hashlib.sha256(body).hexdigest())
    (ROOT / 'compas_download_manifest.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps({k: v for k, v in report.items() if k != 'files'}))

if __name__ == '__main__':
    try:
        main()
    except Exception as exc:
        print('COMPAS_GET_FAILED', type(exc).__name__)
        raise SystemExit(1)
