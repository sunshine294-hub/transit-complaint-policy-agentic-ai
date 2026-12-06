"""Link inspected official hours to existing facilities; preserve unresolved identities."""
import hashlib
import json
import math
import re
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]

def read(name):
    return (HERE / 'raw' / (name + '.txt')).read_text(encoding='utf-8')

def distance(a, b):
    return math.hypot((a[0]-b[0])*111195, (a[1]-b[1])*111195*math.cos(math.radians((a[0]+b[0])/2)))

def main():
    all_facilities = json.loads((ROOT / 'vulnerability_map/output/facilities.json').read_text(encoding='utf-8'))['facilities']
    manifest = json.loads((HERE / 'collection_manifest.json').read_text(encoding='utf-8'))
    sources = {row['id']: row for row in manifest['sources'] if row['status'] == 'archived'}
    linked = {}
    notes = {}
    offices = [
        ('yanggam', 'osm-node-414873701', '양감면', '초록로 7'),
        ('ujeong', 'osm-node-414885599', '우정읍', '쌍봉로 109-14'),
        ('hyangnam', 'osm-way-469217759', '향남읍', '발안로 89'),
        ('mado', 'osm-node-4633874406', '마도면', '마도북로 389'),
        ('songsan', 'osm-way-472035844', '송산면', '매봉산길 12'),
        ('seosin', 'osm-node-4639341823', '서신면', '궁평항로 1702'),
        ('paltan', 'osm-way-469038343', '팔탄면', '구장길 14'),
        ('jangan', 'osm-way-468942869', '장안면', '포승장안로 1460-7'),
        ('saesol', 'osm-node-7819627779', '새솔동', '수노을중앙로 178'),
    ]
    by_id = {f['id']: f for f in all_facilities}
    def record(fid, source, days, meaning, match_basis, **extra):
        s = sources[source]
        linked[fid] = dict(name=by_id[fid]['name'], category=by_id[fid]['category'], status='verified_schedule', days=days,
                           sourceUrl=s['url'], verifiedAt=s['requestedAt'], sourceArchive=s['archive'], sourceSha256=s['sha256'],
                           serviceMeaning=meaning, matchBasis=match_basis, temporaryClosureStatus='not_exhaustively_verified', **extra)
    for source, fid, town, address in offices:
        text = read(source)
        assert town in text and address in text and '평일 오전 09:00 ~오후 06:00' in text, source
        assert address in by_id[fid]['address'], fid
        days = {str(d): [540, 1080] if d <= 5 else [] for d in range(1, 8)}
        record(fid, source, days, '행정복지센터 평일 업무시간. 개별 프로그램·무인발급기 시간은 아님', '시설명+기존 도로명주소 일치', holidayPolicy='unknown')
    for source, fid, title in [('library_samgoe_guide', 'osm-node-368657302', '삼괴'), ('library_namyang_guide', 'osm-way-1058244814', '남양')]:
        text = read(source)
        assert '09:00~22:00' in text and '09:00~18:00' in text and '월요일' in text and title in text
        days = {str(d): [540, 1320 if d <= 5 else 1080] for d in range(1, 8)}
        closed = sorted(set(re.findall(r'searchYmd=(2026-12-\d\d)" class="closed"', (HERE/'raw'/('library_samgoe.html' if title=='삼괴' else 'library_namyang.html')).read_text(encoding='utf-8'))))
        assert closed, source
        temporary_closures=[]
        if title=='삼괴':
            notice=read('library_samgoe')
            notice_title='삼괴도서관 장서점검 및 휴관 안내(2026.12.14~16)'
            assert notice_title in notice and '휴실 대상: 1층 자료실 전체(일반 | 어린이 | 전자)' in notice
            dates=['2026-12-14','2026-12-15','2026-12-16']
            # The homepage's calendar marks only14 December; the written notice
            # additionally closes the modeled general-materials service on15-16.
            closed=sorted(set(closed)|set(dates))
            s=sources['library_samgoe']
            temporary_closures.append(dict(dates=dates,serviceScope='1층 종합·어린이·전자자료실',
                                           excludedServices='열람실·휴게실은 정상 운영(본 자료의 종합자료실 시간과 구분)',
                                           noticeTitle=notice_title,sourceUrl=s['url'],sourceArchive=s['archive'],sourceSha256=s['sha256']))
        location_source='library_samgoe_location' if title=='삼괴' else 'library_namyang_location'
        official_address='우정읍 쌍봉로 109-26' if title=='삼괴' else '남양읍 역골중앙로 143'
        assert official_address in read(location_source)
        record(fid, source, days, '종합자료실 이용시간. 열람실·어린이실·장난감도서관과 구분', '고유 도서관명 일치. 현 공식주소 저장하되 기존 OSM 대표점·실제 출입구 미검증',
               officialAddress=official_address, identitySourceUrls=[sources[location_source]['url']],
               monthlyClosed=[{'dow': 1, 'weeks': [2, 4]}], closedDates=closed, calendarScope=['2026-12-01', '2026-12-31'],
               temporaryClosureEvidence=temporary_closures,
               holidayPolicy='closed' if title=='삼괴' else 'unknown', calendarSourceUrl=sources['library_samgoe' if title=='삼괴' else 'library_namyang']['url'])
    history = read('library_hs_history')
    assert '경기도립발안도서관 개관' in history and '경기도교육청화성도서관으로 개칭' in history
    hours = read('library_hs_hours')
    assert '종합자료실' in hours and '09:00 ~ 20:00' in hours and '09:00 ~ 17:00' in hours and '매주 월요일' in hours
    # Official location page's Kakao WCONGNAMUL coordinates (482285,1009476),
    # EPSG:5181 after division by2.5 -> WGS84(126.920253222,37.133128628).
    fid = 'osm-way-469217757'
    metres = distance((by_id[fid]['lat'], by_id[fid]['lon']), (37.13312862823701, 126.92025322209213))
    assert metres < 20
    record(fid, 'library_hs_hours', {str(d): [] if d==1 else [540,1200 if d<=5 else 1020] for d in range(1,8)},
           '종합자료실 이용시간. 스마트도서관·자유열람실과 구분', '공식 연혁 개칭+공식 지도 위치(기존 대표점과 %.1fm)' % metres,
           holidayPolicy='closed', officialName='경기도교육청화성도서관', identitySourceUrls=[sources['library_hs_history']['url'],sources['library_hs_location']['url']])
    notes['osm-node-368657315'] = dict(status='identity_location_conflict', reason='공식 서신작은도서관은 궁평항로1702 행정복지센터2층. 기존 OSM 좌표가 센터와 약2km 달라 시간 자동 연결 보류', sourceUrl=sources['public_library_list']['url'])
    notes['osm-way-1058244826'] = dict(status='identity_location_conflict', reason='공식 남양읍행정복지센터 주소는 화성시청역로36 3층. 기존 OSM 좌표와 현행 위치 일치 미확인', sourceUrl=sources['namyang']['url'])
    for f in all_facilities:
        if f['category'] in ['public_service','library','welfare','market'] and f['id'] not in linked:
            notes.setdefault(f['id'], dict(status='hours_unknown', reason='현행 공식 이용시간과 시설 동일성을 함께 확인하지 못함. 상시운영 또는 폐쇄로 대입하지 않음'))
    output = dict(schemaVersion=1, generatedAt=datetime.now(timezone.utc).isoformat(), scope='Existing facility inventory only; no invented facilities, coordinates or schedules',
                  sourceManifest='collection_manifest.json', sourceInventorySha256=hashlib.sha256((ROOT/'vulnerability_map/output/facilities.json').read_bytes()).hexdigest(),
                  facilities=linked, unresolved=notes,
                  limits=['운영 확인 범주는 공개 정규 이용시간을 확인한 시설의 하한이며 전체 시설의 실제 영업 여부가 아님',
                          '임시휴관·민원 접수마감·점심 중단·개별 서비스 자격은 별도 확인 필요',
                          '의료기관 시간은 기존 국립중앙의료원 연결 자료를 별도로 유지',
                          '서신작은도서관·남양읍센터 위치 충돌은 기존 시설목록 좌표를 수정하지 않고 연결 보류'])
    (HERE/'facility_hours.json').write_text(json.dumps(output,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    print(json.dumps({'linked':len(linked),'unresolved':len(notes),'byCategory':{c:sum(r['category']==c for r in linked.values()) for c in ['public_service','library']}},ensure_ascii=False))

if __name__ == '__main__':
    main()
