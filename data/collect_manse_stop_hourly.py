"""Fetch and verify public STCIS stop-hour counts, one station per official request."""
import argparse
import csv
import hashlib
import json
import re
import time
import threading
from collections import Counter
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
from pathlib import Path

import requests
from bs4 import BeautifulSoup

DATA = Path(__file__).resolve().parent
OUT = DATA / '만세구_시간대별_수요공급_분석/추가수집_20261127'
BASE = 'https://www.stcis.go.kr'
DAY = '2026-11-14'
# --to-day를 주면 DAY~TO_DAY 기간(최대 14일)을 정류소당 요청 1번으로 받는다. 응답은 날짜별 줄로 나뉜다.
TO_DAY = None


def raw_name(sid):
    return f'{sid}_{DAY}.html' if not TO_DAY else f'{sid}_{DAY}_{TO_DAY}.html'
LOCAL = threading.local()
# 연속 실패가 이어지면(차단·점검) 남은 정류소에 요청하지 않고 이번 실행을 끝낸다. 남은 곳은 다음 실행에서 이어받는다.
ABORT = threading.Event()
FAIL_LOCK = threading.Lock()
FAILS = [0]
MAX_CONSECUTIVE_ERRORS = 6
RATE_LOCK = threading.Lock()
NEXT_REQUEST = 0.0
INTERVAL = 1.5


def throttle():
    global NEXT_REQUEST
    with RATE_LOCK:
        now=time.monotonic()
        delay=max(0,NEXT_REQUEST-now)
        NEXT_REQUEST=max(now,NEXT_REQUEST)+INTERVAL
    if delay:
        time.sleep(delay)


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def write_csv(name, rows, fields):
    with (OUT / name).open('w', encoding='utf-8-sig', newline='') as stream:
        writer = csv.DictWriter(stream, fieldnames=fields)
        writer.writeheader()
        writer.writerows(rows)


def request(session, endpoint, params, destination):
    if destination.exists():
        return destination.read_bytes()
    for attempt in range(2):
        try:
            throttle()
            response = session.post(BASE + endpoint, data=params, timeout=(15, 30))
            response.raise_for_status()
            break
        except requests.RequestException:
            if attempt == 1:
                raise
            time.sleep(.5)
    text = re.sub(r';jsessionid=[A-Za-z0-9._-]+', '', response.text, flags=re.I)
    raw = text.encode('utf-8')
    destination.write_bytes(raw)
    with (OUT / 'requests.jsonl').open('a', encoding='utf-8') as stream:
        stream.write(json.dumps(dict(retrieved_utc=datetime.now(timezone.utc).isoformat(),
            url=BASE + endpoint, parameters=params, http_status=response.status_code,
            response_file=str(destination.relative_to(OUT)), sanitized_sha256=sha(raw)), ensure_ascii=False) + '\n')
    return raw


def session():
    s = requests.Session()
    s.headers.update({'User-Agent': 'Mozilla/5.0', 'Referer': BASE + '/pivotIndi/wpsPivotIndicator.do?indiClss=IC03&indiSel=IC0308&siteGb=P',
                      'Origin': BASE, 'X-Requested-With': 'XMLHttpRequest'})
    return s


def picker_parameters(page=1, ars=''):
    return dict(searchDateGubun='3', searchFromDay=DAY, searchToDay=DAY,
        searchFromYear=DAY[:4], searchToYear=DAY[:4], searchFromMonth=DAY[:7].replace('-',''), searchToMonth=DAY[:7].replace('-',''),
        searchPopSttnZoneSd='41', searchPopSttnZoneSgg='41591', searchPopSttnZoneEmd='',
        popupSearchSttnNma='', popupSearchSttnArsno=ars, indiCd='Z01723', pageIndex=str(page))


def choices(raw):
    return [n['value'] for n in BeautifulSoup(raw, 'html.parser').select('input[name="chkSttn"]')]


def parse_report(raw, choice):
    doc = BeautifulSoup(raw, 'html.parser')
    first = doc.select_one('#firstcol')
    if first is None:
        text = doc.get_text(' ', strip=True)
        return [], 'no_data_response' if '조회된 조건에 데이터가 없습니다' in text else 'invalid_response'
    returned = list(first.stripped_strings)
    if not returned and '조회된 조건에 데이터가 없습니다' in doc.get_text(' ', strip=True):
        return [], 'no_data_response'
    parts = choice.split('|')
    # 응답 첫 칸: [정류소명, ARS, STCIS 정류소ID, 날짜...] (2026-12 이후) 또는 [정류소명, ARS, 날짜] (이전)
    if len(returned) >= 4 and returned[2] == parts[2]:
        name, ars, dates = returned[0], returned[1], returned[3:]
    elif len(returned) == 3:
        name, ars, dates = returned[0], returned[1], [returned[2]]
    else:
        return [], 'station_or_date_mismatch'
    dates = [d[:10] for d in dates]
    last = TO_DAY or DAY
    if name != parts[4] or ars != parts[5] or not dates or len(set(dates)) != len(dates) or any(d < DAY or d > last for d in dates) or (not TO_DAY and dates != [DAY]):
        return [], 'station_or_date_mismatch'
    hours = [n.get_text(strip=True) for n in doc.select('#table_header td[colspan="2"]')]
    if not hours:
        hours = [n.get_text(strip=True) for n in doc.select('td[colspan="2"].header_style')]
    if len(dates) == 1:
        lines = [[n.get_text(strip=True).replace(',', '') for n in doc.select('#table_div tr#firstTr td')]]
    else:
        lines = [[n.get_text(strip=True).replace(',', '') for n in tr.select('td')] for tr in doc.select('#table_div tr')]
        lines = [l for l in lines if l]
    if hours != [f'{i:02d}' for i in (*range(4,24),*range(4))] or len(lines) != len(dates) or any(len(c) != 48 or not all(v.isdigit() for v in c) for c in lines):
        return [], 'incomplete_hourly_values'
    return [dict(service_date=d, ars=parts[5], stcis_station_id=parts[2],
                 station_name=parts[4], hour=h, boardings=int(c[i*2]), alightings=int(c[i*2+1]),
                 source_sha256=sha(raw)) for d, c in zip(dates, lines) for i,h in enumerate(hours)], 'published'


def form_parameters():
    probe = DATA / '만세구_시간대별_수요공급_분석/public_probe/post_extension_install/public_page.html'
    page = BeautifulSoup(probe.read_bytes(), 'html.parser')
    fields = {n['name']: '' for n in page.select('form[name="frmSearch"] input[name]')}
    s = session()
    metadata = json.loads(request(s, '/pivotIndi/indiInfoAjax.do', dict(siteGb='P',indiClss='IC03',indiSel='IC0308'), OUT/'metadata.json'))
    fields.update({k: v or '' for k,v in metadata['listIndiInfo'].items()})
    source=probe.read_text(encoding='utf-8')
    default_month=re.search(r'var dmMaxMonth = "([^"]+)"',source)[1]
    default_year=re.search(r'var dmMaxYear = "([^"]+)"',source)[1]
    fields.update(siteGb='P', searchDateGubun='3', searchFromDay=DAY, searchToDay=DAY,
                  searchFromDayDD=DAY.replace('-',''), searchFromMonth=default_month, searchToMonth=default_month,
                  searchFromYear=default_year, searchToYear=default_year, rdStgptSel='N', rdAlocSel='N',
                  selectZoneSd='', selectZoneSgg='', searchStgptZoneSd='',searchStgptZoneSgg='',
                  searchStgptZoneEmd='AL',searchAlocZoneSd='',searchAlocZoneSgg='',searchAlocZoneEmd='AL')
    assert fields['indiCd'] == 'Z01723'
    return fields


def fetch_one(choice, fields):
    parts = choice.split('|')
    if len(parts) != 7 or parts[-1] != '1':
        return dict(choice=choice,stcis_station_id=parts[2],ars=parts[5],station_name=parts[4],
                    service_date=DAY,status='grouped_station_not_automatically_used',rows=0,error=''), []
    params = dict(fields, tcboIdSttn=parts[0], excclcAreaCdSttn=parts[1], sttnId=parts[2],
                  sttnIdGrp='', sttnSdCd='41', sttnSggCd=parts[3])
    if TO_DAY:
        params.update(searchToDay=TO_DAY)
    dest = OUT/'raw'/raw_name(parts[2])
    status, rows, error = 'not_attempted', [], ''
    if not hasattr(LOCAL,'session'):
        LOCAL.session=session()
        LOCAL.ready=False
    s=LOCAL.session
    if ABORT.is_set():
        return dict(choice=choice, stcis_station_id=parts[2], ars=parts[5],station_name=parts[4],
                    service_date=DAY, status='not_attempted', rows=0, error='stopped_after_consecutive_errors'), []
    for attempt in range(3):
        try:
            if not LOCAL.ready:
                throttle()
                s.get(BASE + '/pivotIndi/wpsPivotIndicator.do?indiClss=IC03&indiSel=IC0308&siteGb=P',timeout=(10,25)).raise_for_status()
                throttle()
                s.post(BASE + '/pivotIndi/indiInfoAjax.do',data=dict(siteGb='P',indiClss='IC03',indiSel='IC0308'),timeout=(10,25)).raise_for_status()
                LOCAL.ready=True
            raw = request(s, '/pivotIndi/indicatorAjax.do', params, dest)
            rows, status = parse_report(raw, choice)
            break
        except (requests.RequestException, ValueError) as exc:
            status, error = 'request_error', type(exc).__name__
            # 서버가 느려지거나 막히면 세션을 새로 열고 점점 길게 쉰 뒤 다시 시도한다(15초, 45초).
            LOCAL.session=s=session()
            LOCAL.ready=False
            if attempt < 2:
                time.sleep(15*(3**attempt))
    with FAIL_LOCK:
        FAILS[0] = FAILS[0]+1 if status == 'request_error' else 0
        if FAILS[0] >= MAX_CONSECUTIVE_ERRORS:
            ABORT.set()
    return dict(choice=choice, stcis_station_id=parts[2], ars=parts[5],station_name=parts[4],
                service_date=DAY, status=status, rows=len(rows), error=error), rows


def build():
    records = []
    for f in sorted((OUT/'status').glob('*.json')):
        records.append(json.loads(f.read_text(encoding='utf-8')))
    all_rows = []
    for r in records:
        if r['status'] == 'published':
            raw = (OUT/'raw'/raw_name(r['stcis_station_id'])).read_bytes()
            rows, status = parse_report(raw, r['choice'])
            assert status == 'published'
            all_rows.extend(rows)
    ids = set()
    with (DATA/'ridership/stcis_openapi_20261127/manse_bus_stations.csv').open(encoding='utf-8-sig',newline='') as f:
        for r in csv.DictReader(f):
            ids.add((r['sttnId'],r['bimsId'],r['sttnArsno'].zfill(5)))
    mapping = {}
    for sid,bims,ars in ids:
        mapping.setdefault((sid,ars),set()).add(bims)
    joined, unmapped = [], []
    for r in all_rows:
        bims = mapping.get((r['stcis_station_id'],r['ars'].zfill(5)),set())
        item = dict(r,gbis_station_id=next(iter(bims)) if len(bims)==1 else '')
        (joined if item['gbis_station_id'] else unmapped).append(item)
    fields = ['service_date','ars','stcis_station_id','gbis_station_id','station_name','hour','boardings','alightings','source_sha256']
    assert len({(r['service_date'],r['stcis_station_id'],r['hour']) for r in all_rows})==len(all_rows)
    write_csv('stcis_stop_hour_verified.csv',joined,fields)
    write_csv('stcis_stop_hour_unmapped.csv',unmapped,fields)
    write_csv('query_coverage.csv',records,['choice','stcis_station_id','ars','station_name','service_date','status','rows','error'])
    summary=dict(assembled_utc=datetime.now(timezone.utc).isoformat(),day=DAY,queried_stations=len(records),statuses=dict(Counter(r['status'] for r in records)),
                 verified_rows=len(all_rows),mapped_rows=len(joined),unmapped_rows=len(unmapped))
    page_files=sorted((OUT/'picker').glob('page_*.html'))
    cached_choices=list(dict.fromkeys(c for p in page_files for c in choices(p.read_bytes())))
    by_choice={r['choice']:r for r in records}
    inventory=[]
    for c in dict.fromkeys(cached_choices+list(by_choice)):
        bits=c.split('|')
        known=by_choice.get(c,{})
        inventory.append(dict(stcis_station_id=bits[2],ars=bits[5],station_name=bits[4],
                              status=known.get('status','not_attempted'),
                              verified_hour_rows=known.get('rows',0)))
    write_csv('station_collection_inventory.csv',inventory,
              ['stcis_station_id','ars','station_name','status','verified_hour_rows'])
    total_match=re.search(r'총\s*:\s*([\d,]+)\s*건',page_files[0].read_text(encoding='utf-8')) if page_files else None
    total=int(total_match[1].replace(',','')) if total_match else None
    summary.update(official_picker_total=total,cached_picker_pages=len(page_files),
                   cached_picker_choices=len(cached_choices),known_unique_choices=len(inventory),
                   not_attempted_known_choices=sum(r['status']=='not_attempted' for r in inventory),
                   collection_complete=bool(total and len(records)==total and all(r['status'] in ('published','no_data_response') for r in records)))
    (OUT/'summary.json').write_text(json.dumps(summary,ensure_ascii=False,indent=2),encoding='utf-8')
    print(json.dumps(summary,ensure_ascii=False),flush=True)


def main():
    global DAY, OUT, INTERVAL, TO_DAY
    parser=argparse.ArgumentParser()
    parser.add_argument('--pilot',action='store_true')
    parser.add_argument('--collect',action='store_true')
    parser.add_argument('--build',action='store_true')
    parser.add_argument('--workers',type=int,default=3)
    parser.add_argument('--run',default='')
    parser.add_argument('--to-day',default='',help='YYYY-MM-DD 기간 끝(DAY 포함 최대 14일). 정류소당 요청 1번으로 기간 전체를 받는다')
    parser.add_argument('--skip-done-in',default='',help='쉼표로 구분한 run 폴더들. 모든 폴더에서 이미 받은(published/no_data) 정류소는 건너뛴다')
    parser.add_argument('--cached',action='store_true',help='use already verified public picker pages without network pagination')
    parser.add_argument('--limit',type=int,default=0)
    parser.add_argument('--interval',type=float,default=1.5)
    parser.add_argument('--cooldown',type=float,default=0)
    parser.add_argument('--priority-supply',action='store_true')
    parser.add_argument('--batch-size',type=int,default=0)
    parser.add_argument('--day',default='',help='YYYY-MM-DD service date (default 2026-11-14)')
    args=parser.parse_args()
    if args.day:
        if not re.fullmatch(r'\d{4}-\d{2}-\d{2}',args.day):
            raise ValueError('day must be YYYY-MM-DD')
        DAY=args.day
    if args.to_day:
        if not re.fullmatch(r'\d{4}-\d{2}-\d{2}',args.to_day):
            parser.error('--to-day must be YYYY-MM-DD')
        span=(datetime.fromisoformat(args.to_day)-datetime.fromisoformat(DAY)).days
        if span<1 or span>13:
            parser.error('--to-day must be 1..13 days after --day (STCIS 최대 14일)')
        TO_DAY=args.to_day
    INTERVAL=max(.5,args.interval)
    if args.cooldown:
        time.sleep(min(60,max(0,args.cooldown)))
    if args.run:
        parent=OUT.resolve()
        child=(OUT/args.run).resolve()
        if not child.is_relative_to(parent):
            raise ValueError('run must stay inside output directory')
        OUT=child
    OUT.mkdir(parents=True,exist_ok=True)
    (OUT/'raw').mkdir(exist_ok=True)
    (OUT/'status').mkdir(exist_ok=True)
    (OUT/'picker').mkdir(exist_ok=True)
    if args.build:
        build()
        return
    fields=form_parameters()
    selected=[]
    s=session()
    if args.pilot:
        for ars in ('60023','36001','36002'):
            selected.extend(choices(request(s,'/pivotIndi/sttnListAjax.do',picker_parameters(ars=ars),OUT/'picker'/f'ars_{ars}.html')))
    elif args.cached:
        for p in sorted((OUT/'picker').glob('page_*.html')):
            selected.extend(choices(p.read_bytes()))
    elif args.collect:
        first=request(s,'/pivotIndi/sttnListAjax.do',picker_parameters(),OUT/'picker'/'page_001.html')
        total_pages=max(map(int,re.findall(r'sttnPaging\((\d+)\)',first.decode('utf-8'))))
        selected.extend(choices(first))
        def fetch_page(page):
            dest=OUT/'picker'/f'page_{page:03d}.html'
            if ABORT.is_set() and not dest.exists():
                return page,[]
            if not hasattr(LOCAL,'picker_session'):
                LOCAL.picker_session=session()
            try:
                items=choices(request(LOCAL.picker_session,'/pivotIndi/sttnListAjax.do',picker_parameters(page),dest))
            except requests.RequestException as exc:
                print(f'picker page {page}: {type(exc).__name__}',flush=True)
                # 정류소 목록 요청도 3번 연이어 실패하면(차단·점검) 더 보내지 않고 이번 실행을 끝낸다.
                with FAIL_LOCK:
                    FAILS[0]+=1
                    if FAILS[0]>=3:
                        ABORT.set()
                return page,[]
            with FAIL_LOCK:
                FAILS[0]=0
            return page,items
        page_rows={1:choices(first)}
        with ThreadPoolExecutor(max_workers=max(1,min(args.workers,2))) as picker_pool:
            for i,(page,items) in enumerate(picker_pool.map(fetch_page,range(2,total_pages+1)),2):
                page_rows[page]=items
                if i%20==0:
                    print(f'picker {i}/{total_pages}',flush=True)
        selected=[c for page in sorted(page_rows) for c in page_rows[page]]
        missing=[page for page,items in page_rows.items() if not items]
        (OUT/'picker_coverage.json').write_text(json.dumps(dict(expected_pages=total_pages,missing_pages=missing,
            returned_choices=len(selected)),indent=2),encoding='utf-8')
        if ABORT.is_set():
            print(json.dumps(dict(stopped='picker_request_errors',missing_pages=len(missing)),ensure_ascii=False),flush=True)
            build()
            return
    else:
        parser.error('choose --pilot, --collect or --build')
    selected=list(dict.fromkeys(selected))
    if args.priority_supply:
        supplied=set()
        for p in (DATA/'followup/service/new_public_20261125').glob('*_coverage.csv'):
            with p.open(encoding='utf-8-sig',newline='') as stream:
                supplied.update(r['station_id'] for r in csv.DictReader(stream) if r['service_date']==DAY)
        with (DATA/'ridership/stcis_openapi_20261127/manse_bus_stations.csv').open(encoding='utf-8-sig',newline='') as stream:
            api={r['sttnId']:r['bimsId'] for r in csv.DictReader(stream)}
        selected.sort(key=lambda c:(api.get(c.split('|')[2]) not in supplied,c.split('|')[5]))
    if args.limit:
        selected=selected[:args.limit]
    (OUT/'selected_choices.json').write_text(json.dumps(selected,ensure_ascii=False,indent=2),encoding='utf-8')
    FINAL=('published','no_data_response','grouped_station_not_automatically_used')
    def done_in(folder,sid):
        f=folder/'status'/f'{sid}.json'
        return f.exists() and json.loads(f.read_text(encoding='utf-8')).get('status') in FINAL
    others=[(OUT.parent/r.strip()) for r in args.skip_done_in.split(',') if r.strip()]
    pending=[]
    for c in selected:
        sid=c.split('|')[2]
        if done_in(OUT,sid):
            continue
        # 날짜별 run에서 이미 모두 받은 정류소는 기간 조회를 하지 않는다.
        if others and all(done_in(o,sid) for o in others):
            continue
        pending.append(c)
    if args.batch_size:
        pending=pending[:args.batch_size]
    with ThreadPoolExecutor(max_workers=max(1,min(args.workers,4))) as pool:
        futures={pool.submit(fetch_one,c,fields):c for c in pending}
        for i,f in enumerate(as_completed(futures),1):
            status,rows=f.result()
            if status['status']=='not_attempted':
                continue
            (OUT/'status'/f'{status["stcis_station_id"]}.json').write_text(json.dumps(status,ensure_ascii=False,indent=2),encoding='utf-8')
            if args.pilot or i%25==0:
                print(json.dumps(dict(completed=i,total=len(selected),**status),ensure_ascii=False),flush=True)
            if i%100==0:
                build()
    if ABORT.is_set():
        print(json.dumps(dict(stopped='consecutive_request_errors',limit=MAX_CONSECUTIVE_ERRORS),ensure_ascii=False),flush=True)
    build()


if __name__=='__main__':
    main()
