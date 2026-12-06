"""Download publicly available research PDFs; validate bytes and parse every PDF."""
from pathlib import Path
import concurrent.futures
import hashlib
import json
import requests
import sys
from pypdf import PdfReader

ROOT = Path(__file__).resolve().parent
PAPERS = [
    ('01_Ye_2015_HMM_Driving_Route_Predictions', ['https://repository.up.ac.za/bitstreams/b564f8fb-21bd-4a10-98d7-6c4426256a8a/download']),
    ('02_Oberoi_2024_Proactive_MaaS_Recommendations', ['https://www.scitepress.org/Papers/2024/126871/126871.pdf']),
    ('03_Sauer_2020_One_to_Many_Journey_Planning', ['https://drops.dagstuhl.de/storage/01oasics/oasics-vol085-atmos2020/OASIcs.ATMOS.2020.1/OASIcs.ATMOS.2020.1.pdf']),
    ('04_Forsch_2021_Multimodal_Travel_Time_Maps', ['https://e-docs.geo-leo.de/server/api/core/bitstreams/32651f9d-d4a3-447f-94f0-40509d410641/content']),
    ('05_Liu_2025_GTFS_Spatiotemporal_Networks', ['https://www.mdpi.com/2078-2489/16/1/24/pdf', 'https://arxiv.org/pdf/2405.02760']),
    ('06_Krumm_Horvitz_2006_Predestination', ['https://www.microsoft.com/en-us/research/wp-content/uploads/2006/09/predestination.pdf']),
    ('07_van_Ardenne_2025_Personalised_Passenger_Information_Review', ['https://pure.tudelft.nl/ws/portalfiles/portal/257310429/Personalised_passenger_information_systems_in_public_transport_a_review_and_a_5-level_personalisation_taxonomy.pdf']),
]

def collect(item):
    stem, urls = item
    failures = []
    for url in urls:
        try:
            response = requests.get(url, timeout=45, headers={'User-Agent': 'AcademicResearchCollection/1.0'})
            response.raise_for_status()
            if not response.content.startswith(b'%PDF'):
                raise ValueError('Response is not PDF')
            path = ROOT / (stem + '.pdf')
            path.write_bytes(response.content)
            reader = PdfReader(path)
            page_text = [(page.extract_text() or '') for page in reader.pages]
            if not any(page_text):
                raise ValueError('PDF has no extractable text')
            (ROOT / (stem + '.txt')).write_text('\n\n'.join(f'--- PDF page {i+1} ---\n{text}' for i, text in enumerate(page_text)), encoding='utf-8')
            return dict(file=path.name, status='saved_and_parsed', requested_url=url, final_url=response.url,
                        bytes=path.stat().st_size, pages=len(reader.pages), sha256=hashlib.sha256(response.content).hexdigest(),
                        fallback_used=(url != urls[0]), failed_attempts=failures)
        except Exception as exc:
            failures.append(dict(url=url, error=str(exc)))
    return dict(file=stem + '.pdf', status='not_downloaded', failed_attempts=failures)

if __name__ == '__main__':
    selected = [p for p in PAPERS if not sys.argv[1:] or p[0].startswith(sys.argv[1])]
    with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
        records = list(pool.map(collect, selected))
    manifest = ROOT / 'download_manifest.json'
    if sys.argv[1:] and manifest.exists():
        old = json.loads(manifest.read_text(encoding='utf-8'))
        records = [r for r in old if r['file'] not in {n['file'] for n in records}] + records
    (ROOT / 'download_manifest.json').write_text(json.dumps(records, ensure_ascii=False, indent=2), encoding='utf-8')
    for record in records:
        print(record['file'], record['status'], record.get('pages'), record.get('bytes'))
