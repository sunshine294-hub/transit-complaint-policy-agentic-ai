"""GBIS 노선 원장(GGD_RouteInfo_M.xlsx)에서 팀 분석 12개 노선의 첫차·막차·배차간격을 뽑는다.
실행: python -I data/team_manse_20261205/extract_route_times.py
출력: data/team_manse_20261205/route_times.csv (build.cjs가 대체 노선 운행 시간 판정에 사용)"""
import csv, os, sys
import openpyxl

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SRC = os.path.join(ROOT, 'data', 'transit', 'gbis', 'GGD_RouteInfo_M.xlsx')
OUT = os.path.join(ROOT, 'data', 'team_manse_20261205', 'route_times.csv')
ROUTES = {'1002', '1008', '3102', '5101', '5609', '8155', '8156', '8471', '8472', '9802', 'G1003', 'G8157'}

ws = openpyxl.load_workbook(SRC, read_only=True).worksheets[0]
ws.reset_dimensions()
rows = ws.iter_rows(values_only=True)
head = [str(h).strip() if h is not None else '' for h in next(rows)]
col = {h: i for i, h in enumerate(head)}
want = ['노선번호', '노선ID', '관할관청', '기점', '종점', '주중배차간격', '주말배차간격', '상행첫차', '상행막차', '하행첫차', '하행막차']
out = []
for r in rows:
    if not r: continue
    v = lambda k: '' if col[k] >= len(r) or r[col[k]] is None else str(r[col[k]]).strip()
    if v('노선번호') in ROUTES: out.append([v(k) for k in want])
out.sort(key=lambda x: x[0])
with open(OUT, 'w', encoding='utf-8', newline='') as f:
    w = csv.writer(f); w.writerow(want); w.writerows(out)
found = {x[0] for x in out}
print('wrote', OUT, len(out), 'rows; missing:', sorted(ROUTES - found), file=sys.stderr)
