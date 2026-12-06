
"""Join public route-license files to transit.sqlite routes (read-only)."""
import csv, io, re, sqlite3, sys, json, statistics as st, datetime
from pathlib import Path
RAW = Path(sys.argv[1]); DB = sys.argv[2]; GBIS = sys.argv[3]; OUTD = Path(sys.argv[4])
def rd(p):
    b = p.read_bytes()
    for e in ('utf-8-sig', 'cp949'):
        try: return list(csv.DictReader(io.StringIO(b.decode(e))))
        except UnicodeDecodeError: pass
def nn(s): return re.sub(r'\s', '', (s or '')).replace('번(', '(').rstrip('번') if s else ''
def ns(s): return re.sub(r'[\s.·()（）\-]', '', s or '')
def co(s): return re.sub(r'^화성-|\(주\)|㈜|\s', '', s or '')
suwon = rd(RAW/'suwon_city_routes_20260915.source.csv')
hsc = rd(RAW/'hs_city_routes_20260201.source.csv')
hsv = rd(RAW/'hs_village_routes_20260201.source.csv')
ans = rd(RAW/'ansan_city_routes_20260205.source.csv')
gb = {r['routeId']: r for r in csv.DictReader(open(GBIS, encoding='utf-8-sig'))}
c = sqlite3.connect(f'file:{DB}?mode=ro', uri=True)
routes = c.execute('select route_id,name,admin from routes order by route_id').fetchall()
veh = {}
for rid, v in c.execute("select distinct route_id, vehicle_id from observations where vehicle_id<>''"):
    veh.setdefault(rid, set()).add(v)
names = {r[0]: r[1] for r in routes}
obs = {}
for rid, d, v in c.execute("select route_id,service_date,count(distinct vehicle_id) from observations where vehicle_id<>'' group by 1,2"):
    obs.setdefault(rid, {'wd': [], 'we': []})['wd' if datetime.date.fromisoformat(d).weekday() < 5 else 'we'].append(v)
sw_by_id = {r['노선아이디']: r for r in suwon}
ALIAS = {'22-3(화성의과대)': '22-3(신경대)'}
def cand(rows, name, f_no='노선번호'):
    name = ALIAS.get(name, name)
    return [r for r in rows if nn(r[f_no]) == nn(name)]
out = []
for rid, name, admin in routes:
    g = gb.get(rid, {}); gco = co(g.get('companyName')); gst = ns(g.get('startStationName')); gen = ns(g.get('endStationName'))
    rec = dict(route_id=rid, 노선=name, GBIS관할=g.get('adminName') or admin or '', GBIS업체=g.get('companyName', ''), GBIS노선유형=g.get('routeTypeCd', ''),
               인가대수='', 등록대수='', 인가자료='', 인가자료기준일='', 인가업체='', 인가기점='', 인가종점='', 매칭방법='', 비고='')
    hit = None
    if rid in sw_by_id:
        r = sw_by_id[rid]; hit = ('수원시 시내버스노선현황', r['데이터기준일자'], r['업체명'], r['기점정류소'], r['종점정류소'], r['인가대수'], r['등록대수'], 'route_id 일치')
    else:
        for label, rows, basis, cnt_col in (('화성시 시내버스노선현황', hsc, '2026-02-01', '인가대수'), ('화성시 마을버스노선현황', hsv, '2026-02-01', '인가대수'), ('안산시 시내버스노선 정보(운행대수)', ans, None, '운행대수')):
            cs = cand(rows, name)
            okc = [r for r in cs if gco and co(r.get('운행업체') or r.get('업체명')) == gco]
            oks = [r for r in okc if ns(r['기점']) in (gst, gen) or ns(r['종점']) in (gst, gen)]
            pick, how = None, ''
            if len(oks) == 1: pick, how = oks[0], '노선번호+업체+기종점 일치'
            elif len(okc) == 1: pick, how = okc[0], '노선번호+업체 일치(기종점 상이)'
            elif not okc and g:
                sx = [r for r in cs if ns(r['기점']) in (gst, gen) and ns(r['종점']) in (gst, gen)]
                if len(sx) == 1: pick, how = sx[0], '노선번호+기종점 일치(업체명 상이)'
            if pick: pass
            elif not g and len(cs) == 1: pick, how = cs[0], '노선번호만 일치(GBIS 노선정보 없음)'
            elif len(oks) > 1: rec['비고'] += f'{label} 후보 {len(oks)}건(동일번호·업체·기종점); '
            if pick:
                hit = (label, basis or pick.get('데이터기준일자', ''), pick.get('운행업체') or pick.get('업체명'), pick['기점'], pick['종점'], pick[cnt_col], '', how); break
    if hit:
        rec.update(인가자료=hit[0], 인가자료기준일=hit[1], 인가업체=hit[2], 인가기점=hit[3], 인가종점=hit[4], 인가대수=hit[5], 등록대수=hit[6], 매칭방법=hit[7])
        if hit[5] in ('0', '0.0'): rec['비고'] += '원자료 인가대수 0(공동배차·예비노선 등으로 다른 노선에 합산된 것으로 보이나 원자료에 사유 없음); '
    o = obs.get(rid, {'wd': [], 'we': []})
    rec.update(관측평일일수=len(o['wd']), 관측평일중앙=st.median(o['wd']) if o['wd'] else '', 관측평일최대=max(o['wd']) if o['wd'] else '',
               관측주말중앙=st.median(o['we']) if o['we'] else '')
    vs = veh.get(rid, set())
    shared = sorted(((len(vs & s), o) for o, s in veh.items() if o != rid and vs & s), reverse=True)[:4]
    rec['기간고유차량'] = len(vs)
    rec['차량공유노선'] = '; '.join(f"{names.get(o, o)}({n}/{len(vs)})" for n, o in shared)
    if rec['인가자료'] and '운행대수' not in rec['인가자료']:
        rec['대수_최종'], rec['근거등급'] = rec['인가대수'], 'A 공식 인가대수'
    elif rec['인가자료']:
        rec['대수_최종'], rec['근거등급'] = rec['인가대수'], 'B 시 공개 운행대수'
    elif o['wd']:
        rec['대수_최종'], rec['근거등급'] = rec['관측평일중앙'], 'C GBIS 관측 평일 운행대수(중앙값), 인가값 아님'
    else:
        rec['대수_최종'], rec['근거등급'] = '', 'D 미확보(공개자료·관측 모두 없음)'
    out.append(rec)
OUTD.mkdir(parents=True, exist_ok=True)
with open(OUTD/'manse_route_license_counts.csv', 'w', newline='', encoding='utf-8-sig') as f:
    w = csv.DictWriter(f, fieldnames=list(out[0].keys())); w.writeheader(); w.writerows(out)
from collections import Counter
summ = dict(routes=len(out), matched=sum(1 for r in out if r['인가자료']), by_source=Counter(r['인가자료'] or '(미확보)' for r in out),
            by_method=Counter(r['매칭방법'] or '(미확보)' for r in out), grade=Counter(r['근거등급'][0] for r in out), zero=sum(1 for r in out if r['인가대수'] in ('0','0.0')),
            missing=[(r['route_id'], r['노선'], r['GBIS관할'], r['GBIS업체'], r['비고']) for r in out if not r['인가자료']])
(OUTD/'join_summary.json').write_text(json.dumps(summ, ensure_ascii=False, indent=1, default=list), encoding='utf-8')
print(json.dumps(summ, ensure_ascii=False, default=list))
