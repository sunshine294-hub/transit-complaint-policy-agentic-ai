"""Archive official facility pages; no inferred schedules or credentials."""
import concurrent.futures
import hashlib
import json
import re
import urllib.request
from datetime import datetime, timezone
from html import unescape
from pathlib import Path

HERE = Path(__file__).resolve().parent
SOURCES = {
    'yanggam': 'https://www.hscity.go.kr/manse/msTown/yanggam/yanggamGuide.jsp',
    'ujeong': 'https://www.hscity.go.kr/manse/msTown/ujeong/ujeongGuide.jsp',
    'hyangnam': 'https://www.hscity.go.kr/manse/msTown/hyangnam/hyangnamGuide.jsp',
    'namyang': 'https://www.hscity.go.kr/manse/msTown/namyang/namyangGuide.jsp',
    'mado': 'https://www.hscity.go.kr/manse/msTown/mado/madoGuide.jsp',
    'songsan': 'https://www.hscity.go.kr/manse/msTown/songsan/songsanGuide.jsp',
    'seosin': 'https://www.hscity.go.kr/manse/msTown/seosin/seosinGuide.jsp',
    'paltan': 'https://www.hscity.go.kr/manse/msTown/paltan/paltanGuide.jsp',
    'jangan': 'https://www.hscity.go.kr/manse/msTown/jangan/janganGuide.jsp',
    'saesol': 'https://www.hscity.go.kr/manse/msTown/saesol/saesolGuide.jsp',
    'library_hs_hours': 'https://lib.goe.go.kr/hs/html.do?menu_idx=19',
    'library_hs_history': 'https://lib.goe.go.kr/hs/html.do?menu_idx=56',
    'library_hs_location': 'https://lib.goe.go.kr/hs/html.do?menu_idx=60',
    'library_samgoe': 'https://www.hscitylib.or.kr/sglib/index.do',
    'library_samgoe_guide': 'https://www.hscitylib.or.kr/sglib/menu/10413/contents/40054/contents.do',
    'library_samgoe_location': 'https://www.hscitylib.or.kr/sglib/menu/10418/contents/40057/contents.do',
    'library_namyang': 'https://www.hscitylib.or.kr/nylib/index.do',
    'library_namyang_guide': 'https://www.hscitylib.or.kr/nylib/menu/10151/contents/40030/contents.do',
    'library_namyang_location': 'https://www.hscitylib.or.kr/nylib/menu/10156/contents/40033/contents.do',
    'public_library_list': 'https://www.hscitylib.or.kr/small/menu/10106/program/30060/publicSmallLibList.do',
}

def collect(item):
    key, url = item
    row = {'id': key, 'url': url, 'requestedAt': datetime.now(timezone.utc).isoformat()}
    target = HERE / 'raw' / (key + '.html')
    try:
        req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0 (public-facility-hours-research)'})
        with urllib.request.urlopen(req, timeout=35) as response:
            body = response.read()
            row.update(httpStatus=response.status, finalUrl=response.url)
        target.write_bytes(body)
        html = body.decode('utf-8', errors='replace')
        clean = re.sub(r'<(?:script|style)\b[^>]*>.*?</(?:script|style)>', '', html, flags=re.S | re.I)
        clean = unescape(re.sub(r'<[^>]+>', '\n', clean))
        text = '\n'.join(line.strip() for line in clean.splitlines() if line.strip())
        target.with_suffix('.txt').write_text(text, encoding='utf-8')
        row.update(bytes=len(body), sha256=hashlib.sha256(body).hexdigest(), archive=target.relative_to(HERE).as_posix(), status='archived')
    except Exception as exc:
        row.update(status='failed', error=str(exc))
    return row

if __name__ == '__main__':
    (HERE / 'raw').mkdir(exist_ok=True)
    with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
        results = list(pool.map(collect, SOURCES.items()))
    (HERE / 'collection_manifest.json').write_text(json.dumps({'generatedAt': datetime.now(timezone.utc).isoformat(), 'sources': results}, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps([{'id': r['id'], 'status': r['status'], 'bytes': r.get('bytes'), 'error': r.get('error')} for r in results], ensure_ascii=False))
