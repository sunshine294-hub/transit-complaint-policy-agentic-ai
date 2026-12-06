"""Extract base fares from the archived official HTML; no journey pricing."""
import hashlib
import json
from pathlib import Path
from bs4 import BeautifulSoup

HERE = Path(__file__).resolve().parent
URL = 'https://www.gg.go.kr/contents/contents.do?ciIdx=629&menuId=2344'
blob = (HERE / 'gyeonggi_bus_fares.source.html').read_bytes()
soup = BeautifulSoup(blob, 'html.parser')
tables = soup.select('table')
city = next(t for t in tables if '직행좌석' in t.get_text() and '1,650' in t.get_text())
village = next(t for t in tables if '관할시군' in t.get_text() and '화성시' in t.get_text())
rows = []
for tr in city.select('tr')[2:]:
    cells = [x.get_text(' ', strip=True) for x in tr.find_all(['th', 'td'], recursive=False)]
    if len(cells) < 10:
        continue
    for i, age in enumerate(['adult', 'youth', 'child']):
        for j, payment in enumerate(['transport_card', 'cash']):
            rows.append({'route_type': cells[0], 'jurisdiction': '경기도', 'age_group': age,
                         'payment': payment, 'base_fare_krw': int(cells[1 + i * 2 + j].replace(',', '')),
                         'effective_from': '2025-10-25', 'effective_precision': 'day',
                         'checked_at': '2026-11-28', 'source_url': URL, 'source_table': 'G버스 시내버스 요금 현황표'})
for tr in village.select('tr')[2:]:
    cells = [x.get_text(' ', strip=True) for x in tr.find_all(['th', 'td'], recursive=False)]
    if len(cells) < 9 or cells[1] != '화성시':
        continue
    for i, age in enumerate(['adult', 'youth', 'child']):
        for payment, offset in [('transport_card', 2), ('cash', 5)]:
            rows.append({'route_type': '마을', 'jurisdiction': '화성시', 'age_group': age,
                         'payment': payment, 'base_fare_krw': int(cells[offset + i].replace(',', '')),
                         'effective_from': '2025-10', 'effective_precision': 'month',
                         'checked_at': '2026-11-28', 'source_url': URL, 'source_table': 'G버스 마을버스 요금 현황표'})
assert len(rows) == 36
assert next(r['base_fare_krw'] for r in rows if r['route_type'] == '일반' and r['age_group'] == 'adult' and r['payment'] == 'transport_card') == 1650
assert next(r['base_fare_krw'] for r in rows if r['route_type'] == '마을' and r['age_group'] == 'child' and r['payment'] == 'transport_card') == 880
payload = {'schema_version': 1, 'scope': 'published_base_fares_only', 'source_sha256': hashlib.sha256(blob).hexdigest(),
           'limitations': ['노선 ID와 요금유형 매핑을 검증하지 않았습니다.', '거리 할증·환승·조조·지역 지원 및 감면을 계산하지 않습니다.',
                           '일반/청소년/어린이의 세부 연령 및 카드 등록 조건은 별도 확인이 필요합니다.', '마을버스 적용일은 원문에 월까지만 표시되어 있습니다.'], 'fares': rows}
(HERE / 'base_fares.json').write_text(json.dumps(payload, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print(f'Extracted {len(rows)} base fares; source hash {payload["source_sha256"]}')
