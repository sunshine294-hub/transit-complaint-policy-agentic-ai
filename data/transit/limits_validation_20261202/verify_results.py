"""Independent arithmetic/date checks on actual generated reports."""
import hashlib
import json
from datetime import date
from pathlib import Path

HERE = Path(__file__).resolve().parent
read = lambda name: json.loads((HERE/name).read_text(encoding='utf-8'))


def main():
    protocol=read('future_protocol.json')
    assert hashlib.sha256((HERE/'future_protocol.json').read_bytes()).hexdigest() == (HERE/'future_protocol.sha256').read_text().split()[0]
    future=read('temporal_future.json')
    if future['status']=='missing_test_data':
        assert not future['folds']
        assert set(future['missing_test_dates']) <= set(protocol['test_dates'])
    report=read('temporal_current.json')
    assert report['status']=='complete'
    temporal=[]
    for fold in report['folds']:
        target=fold['test_date']
        assert fold['train_dates'] and all(d < target for d in fold['train_dates'])
        assert all(d < target and date.fromisoformat(d).weekday()==date.fromisoformat(target).weekday()
                   for d in fold['baseline_train_dates'])
        for values in fold['methods'].values():
            for n,d,r in [('matched_departures','predicted_departures','prediction_match_rate'),
                          ('matched_departures','observed_departures','observation_recall'),
                          ('downstream_matched','downstream_attempted','downstream_match_rate')]:
                assert values[n] <= values[d]
                expected=round(values[n]/values[d],4) if values[d] else None
                assert values[r]==expected
        metric=fold['methods']['regular_or_representative']
        temporal.append({'test_date':target,'train_dates':fold['train_dates'],
                         'mae_min':metric['errors_absolute'].get('mae_min'),
                         'p90_abs_min':metric['errors_absolute'].get('p90_abs_min'),
                         'observation_recall':metric['observation_recall'],
                         'downstream_excluded_share':metric['downstream_excluded_share']})
    stability={}
    for window,bands in [('all',None),('commute_07_09',[[420,540]]),
                         ('daytime_11_14',[[660,840]]),('evening_17_20',[[1020,1200]])]:
        report=read('stability_'+window+'.json')
        assert report['scope']['bands']==bands and report['scope']['rawLoadCalls']==1
        stability[window]={}
        for dtype,section in report['results'].items():
            assert len(section['routes'])==157
            days=section['dates']
            for row in section['routes']:
                assert set(row['leaveOneOut'])==set(days)
                for label in ('headway60Class','gap60Class'):
                    expected=[d for d,v in row['leaveOneOut'].items()
                              if row['baseline'][label] is not None and v[label] is not None
                              and row['baseline'][label] != v[label]]
                    assert expected==row['sensitivity']['classifications'][label]['flippedDates']
            s=report['summary'][dtype]
            stability[window][dtype]={'dates':len(days),
                'headway60_flipped_routes':s['classifications']['headway60Class']['flippedRoutes'],
                'gap60_flipped_routes':s['classifications']['gap60Class']['flippedRoutes'],
                'assessment_changed_routes':s['classifications']['headway60Class']['assessmentChangedRoutes'],
                'baseline_assessed_routes':s['classifications']['headway60Class']['baselineAssessedRoutes']}
        if window=='all':
            assert report['productionBaselineComparison']['checkedRouteDayTypes']==471
            assert not report['productionBaselineComparison']['mismatches']
    result={'status':'pass','temporal':temporal,'stability':stability,
            'future_status':future['status'],
            'limitations':['Event errors are conditional on matching and dependent stop observations.',
                           'Stable rare/no_record classes do not prove measured service or vulnerability.',
                           'Time windows include full gaps straddling their boundaries; no passenger waits measured.',
                           'No future accuracy result exists while status is missing_test_data.']}
    (HERE/'independent_verification.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8')
    print(json.dumps(result,ensure_ascii=False,indent=2))


if __name__=='__main__':
    main()
