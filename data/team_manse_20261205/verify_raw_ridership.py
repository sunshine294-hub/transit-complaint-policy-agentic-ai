"""Validate generated observations without rereading the large original sources."""
import argparse
import json
import math
from pathlib import Path

from build_raw_ridership import ROOT, ROW_FIELDS


def verify(path):
    text = path.read_text(encoding='utf-8')
    marker = 'window.MANSE_METRO_RIDERSHIP = '
    data = json.loads(text.split(marker, 1)[1].strip().removesuffix(';'))
    assert data['schemaVersion'] == 1
    assert data['rowFields'] == ROW_FIELDS
    assert set(data['months']) == {'2025-10','2025-12'}
    assert len(data['meta']['targetRouteNames']) == 12
    reports = []
    for label, month in list(data['months'].items())+[('legacyDecember',data['legacyDecember'])]:
        points=0;hours=set();zero_points=0
        for key, entry in month['series'].items():
            assert key == entry['route']+'|'+entry['stationId']
            assert len(entry['stationId'])==9 and entry['stationId'].isdigit()
            assert entry['route'] in data['meta']['targetRouteNames']
            assert entry['operators'] and entry['names']
            seen=set()
            for row in entry['rows']:
                assert len(row)==10 and all(isinstance(x,(int,float)) and math.isfinite(x) for x in row)
                day,hour,board,alight,recorded,calendar,*averages=row
                assert (day,hour) not in seen
                seen.add((day,hour));hours.add(hour)
                assert day in (0,1,2) and 0<=hour<48
                assert board>=0 and alight>=0 and 1<=recorded<=calendar
                assert calendar==month['calendarDays'][day]
                expected=[board/calendar,alight/calendar,board/recorded,alight/recorded]
                assert all(abs(a-b)<=.00000051 for a,b in zip(averages,expected))
                zero_points+=board==alight==0
                points+=1
        reports.append({'dataset':label,'series':len(month['series']),'points':points,'hourRange':[min(hours),max(hours)],'explicitZeroZeroPoints':zero_points})
    for source in data['meta']['sources']:
        assert source['sourceDateCount']==31
        assert len(source['sha256'])==64 and all(c in '0123456789abcdef' for c in source['sha256'])
        assert sum(source['sourceRowsByDate'].values())==source['rows']
        assert sum(source['hours'].values())==source['rows']
        assert sum(source['targetHours'].values())==source['targetRows']
        assert source['duplicateTargetKeys']==0 and source['invalidTargetCounts']==0
        assert source['seriesCount']==len(data['months'][source['dateRange'][0][:4]+'-'+source['dateRange'][0][4:6]]['series'])
    assert data['legacyDecember']['excludedDates']==['20251225']
    assert data['legacyDecember']['calendarDays']==[22,4,4]
    assert data['months']['2025-12']['calendarDays']==[23,4,4]
    return reports


if __name__ == '__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--input',type=Path,default=ROOT/'vulnerability_map/output/metro_ridership.js')
    args=parser.parse_args()
    print(json.dumps({'status':'passed','datasets':verify(args.input)},ensure_ascii=True))
