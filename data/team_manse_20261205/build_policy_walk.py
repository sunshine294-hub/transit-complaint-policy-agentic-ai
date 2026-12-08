"""정책 시뮬레이션 공동 배정 재계산: 도보 10분 정류장 환승 포함.

팀 저장 결과(raw/ui_20261207 09~12, 298개 취약 조건 공동 용량 제약 LP)는 대체노선을 '같은 정류소번호에서 타고
같은 목적지 정류소에서 내리는' 직결 경로만 썼다. 이 스크립트는 같은 LP를 다시 세우고(직결만 넣으면 저장값 6개를
그대로 재현하는지 먼저 확인), 출발 정류장에서 도보 N분 안의 다른 정류장에서 대체노선을 타고 목적지 정류장에서
도보 N분 안의 정류장에서 내리는 경로를 더해 현행·엄격·완화 재배분 지표를 다시 계산한다.

- 도보 시간 = 직선거리 x 1.3(우회계수) / 1.2 m/s (dashboard/service/routing.cjs 기본값과 같음).
- 정류장 좌표: vulnerability_map/output/risk_score.js (build_risk.cjs 산출, 445개 정류소번호 전부).
- 엄격·완화의 시각 이동(11번 파일)은 저장된 그대로 쓴다. 이동 선택 규칙은 팀 자료에 없어 다시 고르지 않는다.
- 목적지별 수요: 07에 있으면 그 값, 없으면 조건 수요(04, 전환 100%)의 남는 몫을 원 노선 하차 기록 비율로 나눈다.
- 공급 부담 계산은 팀 정의 그대로: 구간 여력 = max(0, 상한 x 공급석 - 기존 구간 부하), 비교가능 구간만 사용.

실행: python data/team_manse_20261205/build_policy_walk.py [--walk 10]
"""
import argparse, collections, csv, datetime, json, math, os, re, sys
import numpy as np
from scipy.optimize import linprog
from scipy.sparse import lil_matrix

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
RAW = os.path.join(HERE, 'raw', 'ui_20261207')
RISK_JS = os.path.join(ROOT, 'vulnerability_map', 'output', 'risk_score.js')
OUT_JS = os.path.join(ROOT, 'vulnerability_map', 'output', 'policy_walk.js')
SPEED, DETOUR, SEATS_PER_TRIP = 1.2, 1.3, 45
SCENARIOS = ('baseline', 'strict', 'moderate')
DAY = {'평일': 'weekday', '토요일': 'saturday', '일요일': 'sunday'}


def rd(name):
    with open(os.path.join(RAW, name), encoding='utf-8-sig', newline='') as fh:
        return list(csv.DictReader(fh))


def num(x):
    return float(x) if x not in ('', None) else None


def load_coords():
    text = open(RISK_JS, encoding='utf-8').read()
    data = json.loads(text[text.index('{'):text.rindex('}') + 1])
    out = {}
    for entries in data['stops'].values():
        for e in entries:
            if e.get('lat') is not None and e.get('lon') is not None:
                out[str(e['ars'])] = (e['lat'], e['lon'])
    return out


def haversine(a, b):
    la1, lo1, la2, lo2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    h = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    return 2 * 6371000 * math.asin(math.sqrt(h))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--walk', type=float, default=10.0, help='출발·목적지 쪽 각각 허용 도보 분')
    args = ap.parse_args()

    c01, c04, c06, c07 = rd('01_stop_hour_diagnosis.csv'), rd('04_stop_alternative_scenarios.csv'), rd('06_user_route_candidates.csv'), rd('07_direct_candidate_capacity.csv')
    c09, c10, c11 = rd('09_policy_condition_results.csv'), rd('10_policy_global_summary.csv'), rd('11_policy_donor_recipient_impacts.csv')
    coords = load_coords()

    prof = collections.defaultdict(list)
    for r in c01:
        prof[(r['route'], r['direction'], r['day_type'], int(r['hour']))].append(r)
    for rows in prof.values():
        rows.sort(key=lambda r: int(r['stop_seq']))
    segrow = {k + (int(r['stop_seq']),): r for k, rows in prof.items() for r in rows}
    names = {r['stop_id']: r['stop_name'] for r in c01}

    conds = {}
    for r in c04:
        if r['threshold_pct'] == '90' and r['transfer_pct'] == '100':
            route, d, seq, sid, day, hr = r['condition_key'].split('|')
            conds[r['condition_id']] = dict(key=r['condition_key'], route=route, dir=d, seq=int(seq), sid=sid, day=day, hour=int(hr),
                                            demand=float(r['demand_ph']), names=[x.strip() for x in r['destination_list'].split('|') if x.strip()])
    dest = collections.defaultdict(dict)
    for r in c06:
        dest[r['condition_id']][int(r['destination_rank'])] = {'sid': r['destination_stop_id'], 'name': r['destination_name']}
    dem07 = collections.defaultdict(dict)
    for r in c07:
        dem07[r['condition_id']][int(r['destination_rank'])] = float(r['destination_demand_ph'])
    estimated_dest = 0
    for cid, c in conds.items():
        rows = prof[(c['route'], c['dir'], c['day'], c['hour'])]
        down = [r for r in rows if int(r['stop_seq']) > c['seq']]
        if cid not in dest:
            byname = {r['stop_name']: r for r in down}
            for i, n in enumerate(c['names'], 1):
                if n in byname:
                    dest[cid][i] = {'sid': byname[n]['stop_id'], 'name': n}
        ds, known = dest[cid], dem07.get(cid, {})
        resid = max(0.0, c['demand'] - sum(known.values()))
        miss = [k for k in ds if k not in known]
        w = {k: sum(num(r['alight_obs']) or 0 for r in down if r['stop_id'] == ds[k]['sid']) for k in miss}
        tw = sum(w.values())
        for k in ds:
            if k in known:
                ds[k]['demand'] = known[k]
            else:
                ds[k]['demand'] = resid * (w[k] / tw if tw > 0 else 1 / len(miss))
                estimated_dest += 1

    def walkmin(a, b):
        if a == b:
            return 0.0
        if a not in coords or b not in coords:
            return None
        return haversine(coords[a], coords[b]) * DETOUR / SPEED / 60

    routes = sorted({(r['route'], r['direction']) for r in c01})

    def build_paths(limit):
        out = []
        for cid, c in conds.items():
            for rank, ds in dest[cid].items():
                for rr, rdir in routes:
                    if rr == c['route']:
                        continue  # 원 노선(혼잡 노선) 자체는 대체가 아님
                    rows = prof.get((rr, rdir, c['day'], c['hour']))
                    if not rows:
                        continue
                    for b in rows:
                        wb = walkmin(c['sid'], b['stop_id'])
                        if wb is None or wb > limit + 1e-9:
                            continue
                        for a in rows:
                            if int(a['stop_seq']) <= int(b['stop_seq']):
                                continue
                            wa = walkmin(a['stop_id'], ds['sid'])
                            if wa is None or wa > limit + 1e-9:
                                continue
                            segs = [r for r in rows if int(b['stop_seq']) <= int(r['stop_seq']) < int(a['stop_seq'])]
                            if not all(r['segment_valid'] == 'True' and r['segment_load'] != '' for r in segs):
                                continue  # 팀 모형과 같이 비교가능 구간만
                            out.append(dict(cid=cid, rank=rank, route=rr, dir=rdir, bsid=b['stop_id'], asid=a['stop_id'],
                                            walk_b=wb, walk_a=wa, direct=(wb == 0 and wa == 0),
                                            segs=[(rr, rdir, c['day'], c['hour'], int(r['stop_seq'])) for r in segs]))
        return out

    def supply_delta(th, sc):
        dl = collections.Counter()
        for m in c11:
            if m['threshold_pct'] == str(th) and m['scenario'] == sc:
                dl[(m['route'], m['direction'], m['day_type'], int(m['add_hour']))] += SEATS_PER_TRIP * int(m['trips_added'])
                dl[(m['route'], m['direction'], m['day_type'], int(m['remove_hour']))] -= SEATS_PER_TRIP * int(m['trips_removed'])
        return dl

    def solve(paths, th, sc):
        dl = supply_delta(th, sc)
        segidx, dkey = {}, {}
        for p in paths:
            for s in p['segs']:
                segidx.setdefault(s, len(segidx))
            dkey.setdefault((p['cid'], p['rank']), len(dkey))
        A = lil_matrix((len(segidx) + len(dkey), len(paths)))
        b = np.zeros(len(segidx) + len(dkey))
        for j, p in enumerate(paths):
            for s in p['segs']:
                A[segidx[s], j] = 1
            A[len(segidx) + dkey[(p['cid'], p['rank'])], j] = 1
        for s, i in segidx.items():
            r = segrow[s]
            b[i] = max(0.0, th / 100 * (float(r['supply_seats_ph']) + dl.get(s[:4], 0)) - float(r['segment_load']))
        for (cid, rank), i in dkey.items():
            b[len(segidx) + i] = dest[cid][rank]['demand']
        # 같은 배정량이면 걷는 시간이 짧은 경로를 쓰도록 아주 작은 가중치(총 배정량에는 영향 없음)
        cvec = np.array([-1 + 1e-6 * (p['walk_b'] + p['walk_a']) for p in paths])
        res = linprog(cvec, A_ub=A.tocsr(), b_ub=b, bounds=(0, None), method='highs')
        if res.status != 0:
            raise SystemExit('LP 실패: %s %s %s' % (th, sc, res.message))
        return res.x

    total_demand = sum(c['demand'] for c in conds.values())

    def summarize(paths, x):
        alloc = collections.Counter()
        walk_alloc = 0.0
        for p, v in zip(paths, x):
            alloc[p['cid']] += v
            if not p['direct']:
                walk_alloc += v
        allocated = sum(alloc.values())
        positive = sum(1 for cid in conds if alloc[cid] > 1e-6)
        full = sum(1 for cid, c in conds.items() if c['demand'] > 0 and alloc[cid] >= c['demand'] - 1e-6)
        return alloc, allocated, walk_alloc, positive, full

    # 1) 재현 확인: 직결 경로만으로 저장 결과 6개를 그대로 얻는지
    direct = build_paths(0)
    stored = {(int(r['threshold_pct']), r['scenario']): r for r in c10}
    repro = []
    for th in (90, 100):
        for sc in SCENARIOS:
            _, allocated, _, positive, full = summarize(direct, solve(direct, th, sc))
            s = stored[(th, sc)]
            repro.append(dict(threshold=th, scenario=sc, storedRate=round(float(s['rate_pct']), 4), recomputedRate=round(allocated / total_demand * 100, 4),
                              storedPositive=int(s['positive_conditions']), recomputedPositive=positive, storedFull=int(s['full_conditions']), recomputedFull=full))
    if any(abs(r['storedRate'] - r['recomputedRate']) > 1e-3 for r in repro):
        raise SystemExit('직결 경로 재현 실패: ' + json.dumps(repro, ensure_ascii=False))

    # 2) 도보 환승 포함 재계산
    paths = build_paths(args.walk)
    n_origin_walk = sum(1 for p in paths if p['walk_b'] > 0)
    n_dest_walk = sum(1 for p in paths if p['walk_a'] > 0)
    glob, cond_rates, path_rows = [], collections.defaultdict(lambda: {90: [None] * 3, 100: [None] * 3}), collections.defaultdict(list)
    for th in (90, 100):
        for si, sc in enumerate(SCENARIOS):
            x = solve(paths, th, sc)
            alloc, allocated, walk_alloc, positive, full = summarize(paths, x)
            s = stored[(th, sc)]
            glob.append(dict(threshold=th, scenario=sc, conditions=len(conds), demand=round(total_demand, 3), allocated=round(allocated, 3),
                             rate=round(allocated / total_demand * 100, 2), storedRate=round(float(s['rate_pct']), 2),
                             walkAllocated=round(walk_alloc, 3), positive=positive, full=full, storedPositive=int(s['positive_conditions']), storedFull=int(s['full_conditions']),
                             moves=int(s['moves']), donorIncreasePp=round(float(s['max_donor_increase_pp']), 2), donorHeadwayIncreaseMin=round(float(s['max_donor_headway_increase_min']), 2)))
            for cid, c in conds.items():
                cond_rates[c['key']][th][si] = round(alloc[cid] / c['demand'] * 100, 2) if c['demand'] > 0 else None
            agg = collections.Counter()
            for p, v in zip(paths, x):
                if v > 1e-4:
                    agg[(p['cid'], p['route'], p['dir'], p['bsid'], p['asid'], round(p['walk_b'], 1), round(p['walk_a'], 1))] += v
            for (cid, route, d, bsid, asid, wb, wa), v in agg.items():
                path_rows[conds[cid]['key']].append([th, si, route, d, names.get(bsid, bsid), wb, names.get(asid, asid), wa, round(v, 3)])

    out = {
        'schemaVersion': 1,
        'meta': 
dict(builtAt=datetime.date.today().isoformat(), script='data/team_manse_20261205/build_policy_walk.py',
                  walkMinutes=args.walk, walkSpeedMps=SPEED, detourFactor=DETOUR, coordinateSource='vulnerability_map/output/risk_score.js',
                  paths=dict(total=len(paths), direct=len(direct), withWalk=len(paths) - len(direct), originWalk=n_origin_walk, destinationWalk=n_dest_walk),
                  estimatedDestinationDemands=estimated_dest, reproduction=repro,
                  notes=['팀 공동 배정 LP(298조건, 공동 용량 제약, 전환 100% 가정)를 다시 세운 결과입니다. 직결 경로만 넣으면 저장 수용률 6개가 그대로 나옵니다.',
                         '출발 정류장과 목적지 정류장에서 각각 도보 %g분(직선거리 x %.1f, %.1f m/s) 안의 정류장에서 대체노선을 타고 내리는 경로를 더했습니다.' % (args.walk, DETOUR, SPEED),
                         '엄격·완화의 시각 이동은 저장된 이동(11번 자료)을 그대로 적용했습니다. 이동 자체를 다시 고르지는 않았습니다.',
                         '같은 시간대 안에서 걷는 시간과 배차 대기는 반영하지 않았고, 원 노선에서 빠지는 수요도 차감하지 않았습니다(팀 모형과 같음).',
                         '조건별 배정은 같은 총량을 내는 해가 여러 개일 수 있어 참고값입니다. 전체 수용률은 하나로 정해집니다.']),
        'global': glob, 'conditions': cond_rates, 'paths': path_rows}
    os.makedirs(os.path.dirname(OUT_JS), exist_ok=True)
    with open(OUT_JS, 'w', encoding='utf-8', newline='\n') as fh:
        fh.write('// 자동 생성: data/team_manse_20261205/build_policy_walk.py (직접 고치지 마세요)\n')
        fh.write('window.MANSE_POLICY_WALK = ' + json.dumps(out, ensure_ascii=False, separators=(',', ':')) + ';\n')
    print(json.dumps(dict(out=os.path.relpath(OUT_JS, ROOT), bytes=os.path.getsize(OUT_JS), paths=out['meta']['paths'],
                          reproduction='ok', rates=[(g['threshold'], g['scenario'], g['storedRate'], g['rate'], g['positive'], g['full']) for g in glob]), ensure_ascii=False))


if __name__ == '__main__':
    main()
