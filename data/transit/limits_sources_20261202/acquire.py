"""Archive public source pages without treating availability as fare validation."""
import hashlib
import json
import re
import urllib.request
import urllib.parse
from datetime import datetime
from pathlib import Path

HERE = Path(__file__).resolve().parent
SOURCES = {
    'airport_operator': 'https://www.buspia.co.kr/m/buspia/subpage/busGuide/airBus.php',
    'airport_operator_desktop': 'https://www.buspia.co.kr/subpage/bus/air_info.php',
    'airport_8822_detail': 'https://www.buspia.co.kr/subpage/bus/air_allTimePop.php?seq=28',
    'airport_8835_detail': 'https://www.buspia.co.kr/subpage/bus/air_allTimePop.php?seq=12',
    'hu_city_routes': 'https://www.hu.or.kr/www/M040000/M040800/M0408002/M04080021.jsp',
    'hu_drt_notice': 'https://www.hu.or.kr/user/bbs/BD_selectBbs.do?q_bbsCode=1006&q_bbscttSn=20260424103313808',
    'gg_fare_examples': 'https://www.gg.go.kr/contents/contents.do?ciIdx=758&menuId=2534',
    'gtrans_drt': 'https://www.gtrans.or.kr/web/lay1/S1T499C500/contents.do',
}


def main():
    rows = []
    for name, url in SOURCES.items():
        row = {'id': name, 'url': url, 'checkedAt': datetime.now().astimezone().isoformat()}
        try:
            request = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0 ManseCoursework/1.0'})
            with urllib.request.urlopen(request, timeout=35) as response:
                body = response.read()
                row.update(status=response.status, resolvedUrl=response.url, contentType=response.headers.get('Content-Type'))
                charset = response.headers.get_content_charset() or 'utf-8'
            target = HERE / (name + '.source.html')
            target.write_bytes(body)
            decoded = body.decode(charset, errors='replace')
            # These excerpts are discovery aids. They do not establish route-specific fares.
            lines = [re.sub(r'\s+', ' ', x).strip() for x in decoded.splitlines()
                     if re.search(r'8822|8835|화성도시형|요금|운임|1,650|1650|H404|거리비례', x)]
            (HERE / (name + '.matches.txt')).write_text('\n'.join(lines), encoding='utf-8')
            row.update(bytes=len(body), sha256=hashlib.sha256(body).hexdigest(), archive=target.name, matchingLines=len(lines))
        except Exception as error:
            row.update(status='failed', error=str(error))
        rows.append(row)
        print(name, row['status'], row.get('matchingLines', 0), flush=True)
    for route, filename in [('8822', '향남인천공항.jpg'), ('8835', '안녕동인천공항.jpg')]:
        name = 'airport_' + route + '_schedule.jpg'
        target = HERE / name
        url = 'https://www.buspia.co.kr/images/airdata/' + urllib.parse.quote(filename)
        if not target.exists():
            with urllib.request.urlopen(url, timeout=35) as response:
                target.write_bytes(response.read())
        if target.exists():
            body = target.read_bytes()
            rows.append({'id': name, 'url': url,
                         'archive': name, 'bytes': len(body), 'sha256': hashlib.sha256(body).hexdigest(),
                         'scope': 'Linked operator image; inspected timetable, no numeric fare table'})
    (HERE / 'sources.json').write_text(json.dumps({'sources': rows, 'scope': 'Public-page retrieval, not route-specific fare verification.'}, ensure_ascii=False, indent=2), encoding='utf-8')


if __name__ == '__main__':
    main()
