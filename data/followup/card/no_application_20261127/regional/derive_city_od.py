from pathlib import Path
import csv,json,hashlib
BASE=Path(__file__).resolve().parent
collected=[];summary={}
for yr in [2024,2025]:
    source=BASE/('gits_'+str(yr)+'_od_file.csv')
    with source.open(encoding='utf-8-sig',newline='') as f:
        data=list(csv.DictReader(f))
    expected=['기점','종점','연도','월','일시','수단','이용객수']
    if not data or list(data[0])!=expected:raise RuntimeError('unexpected public OD schema')
    relevant=[r for r in data if r['기점'] in ('화성시','수원시') and r['종점'] in ('화성시','수원시')]
    collected.extend(relevant)
    summary[str(yr)]={'data_rows':len(data),'origin_missing_rows':sum(not r['기점'] for r in data),'destination_missing_rows':sum(not r['종점'] for r in data),'focused_city_pair_rows':len(relevant),'years':sorted({r['연도'] for r in data}),'months':sorted({r['월'] for r in data}),'day_types':sorted({r['일시'] for r in data}),'modes':sorted({r['수단'] for r in data}),'source_csv_sha256':hashlib.sha256(source.read_bytes()).hexdigest()}
with (BASE/'hwaseong_suwon_city_od_2024_2025.csv').open('w',encoding='utf-8-sig',newline='') as f:
    writer=csv.DictWriter(f,fieldnames=expected);writer.writeheader();writer.writerows(collected)
summary['interpretation']='Observed card-derived administrative-city paired OD aggregate. No route/stop/card IDs; not H404 or stop-pair OD. Representative day-type, not monthly passenger sums.'
(BASE/'city_od_summary.json').write_text(json.dumps(summary,ensure_ascii=False,indent=2),encoding='utf-8')
print('city_od_summary.json written')
