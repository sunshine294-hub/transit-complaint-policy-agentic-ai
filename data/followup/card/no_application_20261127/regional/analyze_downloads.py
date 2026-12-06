from pathlib import Path
import openpyxl,zipfile,json,io,hashlib,csv,warnings
BASE=Path(__file__).resolve().parent
warnings.filterwarnings('ignore',category=UserWarning,module='openpyxl')
out={}
for ident in ['gits_2025_od_file','gits_2024_od_file']:
    path=next((BASE/'raw').rglob(ident+'.bin'))
    b=path.read_bytes()
    info={'source_file':str(path.relative_to(BASE)),'bytes':len(b),'sha256':hashlib.sha256(b).hexdigest()}
    if ident.endswith('2024_od_file'):
        z=zipfile.ZipFile(io.BytesIO(b));info['zip_crc_pass']=z.testzip() is None
        info['zip_members']=[n for n in z.namelist()]
        b=z.read(z.namelist()[0])
    w=openpyxl.load_workbook(io.BytesIO(b),read_only=True,data_only=True)
    sheets=[]
    for sh in w:
        sh.reset_dimensions()
        rows=list(sh.iter_rows(values_only=True))
        sheets.append({'name':sh.title,'rows':len(rows),'columns':max((len(r) for r in rows),default=0),'first_12_rows':[list(r) for r in rows[:12]],'last_2_rows':[list(r) for r in rows[-2:]],'h404_text_rows':sum(any('H404' in str(v) or '400-4' in str(v) for v in r) for r in rows)})
        if sh.title.lower()!='sql':
            with (BASE/(ident+'.csv')).open('w',encoding='utf-8-sig',newline='') as f:csv.writer(f).writerows(rows)
    info['sheets']=sheets
    out[ident]=info
(BASE/'download_validation.json').write_text(json.dumps(out,ensure_ascii=False,indent=2,default=str),encoding='utf-8')
print('download_validation.json written')
