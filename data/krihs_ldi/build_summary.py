"""Summarize values actually displayed by the KRIHS interactive LDI page."""
from pathlib import Path
import csv
import hashlib
import json
import re
from datetime import datetime, timezone

ROOT = Path(__file__).resolve().parent
TOWNS = ['우정읍','향남읍','남양읍','마도면','송산면','서신면','팔탄면','장안면','양감면','새솔동']
DOMAINS = ['건강','보육','교육','안전','여가']
SOURCE = 'https://interactive.krihs.re.kr/interactive/multipleDeprivationIndex?lang=ko'
rows = []
manifest = []
for town in TOWNS:
    raw_file = ROOT / f'{town}_raw.json'
    envelope = json.loads(raw_file.read_text(encoding='utf-8-sig'))
    assert envelope['ok'] is True
    panel = json.loads(envelope['result']['result'])
    assert panel['selected'] == town
    text = panel['text'].split(f'경기도 화성시 {town} ')[-1]
    grade = int(re.search(r'\((\d+)등급\)', text)[1])
    nums = []
    shares = []
    city_nums = []
    for name in ['총합 인구 수','영유아 인구 수','유소년 인구 수','고령 인구 수']:
        match = re.search(re.escape(name) + r'\s+([\d,]+)명\s+([\d,]+)명\s+([\d.]+)%', text)
        assert match, (town, name)
        value, city_value, share = match.groups()
        nums.append(int(value.replace(',', '')))
        city_nums.append(int(city_value.replace(',', '')))
        shares.append(float(share))
        assert abs(nums[-1] / city_nums[-1] * 100 - shares[-1]) <= 0.051
    assert 0 < nums[3] < nums[0]
    row = dict(읍면동=town,리포트지역코드=panel['code'],화면종합등급=grade,
               화면백분위구간='10% 이하' if grade == 1 else '90% 초과' if grade == 10 else f'{(grade-1)*10}~{grade*10}%',
               총인구=nums[0],영유아인구=nums[1],유소년인구=nums[2],고령인구=nums[3],
               계산고령화율_pct=round(nums[3]/nums[0]*100,2),
               화면고령인구_화성시점유율_pct=shares[3])
    for chart, prefix in zip(panel['charts'], ['공급','접근성']):
        assert chart['labels'] == DOMAINS
        values = chart['datasets'][0]['data']
        assert len(values)==5 and all(isinstance(v,(int,float)) and 1<=v<=10 for v in values)
        row.update({prefix+'_'+domain+'_등급':value for domain,value in zip(DOMAINS,values)})
    row['출처URL'] = SOURCE
    rows.append(row)
    for file in [raw_file, *(ROOT/'screenshots').glob(f'{town}_*.png')]:
        manifest.append(dict(file=str(file.relative_to(ROOT)),size=file.stat().st_size,
                             sha256=hashlib.sha256(file.read_bytes()).hexdigest()))
assert len(manifest)==30, len(manifest)
with (ROOT/'manse_ldi_summary.csv').open('w',encoding='utf-8-sig',newline='') as f:
    writer=csv.DictWriter(f,fieldnames=list(rows[0]))
    writer.writeheader(); writer.writerows(rows)
(ROOT/'manse_ldi_summary.json').write_text(json.dumps(dict(source=SOURCE,retrieved_at=datetime.now(timezone.utc).isoformat(),
    reference_year='Not specified by the live page; publication year 2021 is not the data year.',
    grade_direction='Live UI: 1 most deprived, 10 least deprived; differs from PDF numerical grades.',
    counts_note='Page-displayed historical populations, not current population.',rows=rows),ensure_ascii=False,indent=2),encoding='utf-8')
(ROOT/'manifest.json').write_text(json.dumps(manifest,ensure_ascii=False,indent=2),encoding='utf-8')
lines=['| 읍면동 | 화면 종합등급 | 화면 백분위 구간 | 총인구 | 고령인구 | 계산 고령화율 | 접근성 등급: 건강/보육/교육/안전/여가 |',
       '|---|---:|---|---:|---:|---:|---|']
for r in rows:
    lines.append(f"| {r['읍면동']} | {r['화면종합등급']} | {r['화면백분위구간']} | {r['총인구']:,} | {r['고령인구']:,} | {r['계산고령화율_pct']:.2f}% | "+'/'.join(str(r['접근성_'+d+'_등급']) for d in DOMAINS)+' |')
(ROOT/'summary_table.md').write_text('\n'.join(lines)+'\n',encoding='utf-8')
print('\n'.join(lines))
