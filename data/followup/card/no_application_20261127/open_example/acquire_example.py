"""Public GET only. Preserve original CSV privately; emit aggregate quality only."""
import collections
import csv
import datetime as dt
import hashlib
import io
import json
from pathlib import Path
import re
import sys
import urllib.parse
import urllib.request

ROOT=Path(__file__).resolve().parent
PAGE='https://www.data.go.kr/data/15127685/fileData.do'
LIMIT=100_000_000
manifest=[]

def utc():
    return dt.datetime.now(dt.timezone.utc).isoformat()

def get(url,name,limit=LIMIT):
    entry={'url':url,'method':'GET','started_utc':utc(),'max_bytes':limit}
    try:
        with urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':'Mozilla/5.0','Accept':'*/*'}),timeout=45) as response:
            entry.update(http_status=response.status,final_url=response.url,content_type=response.headers.get('Content-Type'),content_length=response.headers.get('Content-Length'))
            length=response.headers.get('Content-Length')
            if length and int(length)>limit:
                entry.update(status='size_limit_no_download')
                return None
            data=response.read(limit+1)
            if len(data)>limit:
                entry.update(status='size_limit_response_discarded')
                return None
        path=ROOT/name
        path.parent.mkdir(parents=True,exist_ok=True)
        path.write_bytes(data)
        entry.update(status='saved',file=name,bytes=len(data),sha256=hashlib.sha256(data).hexdigest())
        return data
    except Exception as exc:
        entry.update(status='failed',http_status=getattr(exc,'code',None),error_type=type(exc).__name__,error=str(exc))
        return None
    finally:
        entry['completed_utc']=utc()
        manifest.append(entry)
        (ROOT/'fetch_manifest.json').write_text(json.dumps(manifest,ensure_ascii=False,indent=2),encoding='utf-8')

def missing(value):
    value=value.strip()
    return value.upper() in ('','NULL','NONE','NAN','N/A','NA','\\N','-') or bool(re.fullmatch('0+',value))

def quality(data):
    encoding=None
    for candidate in ('utf-8-sig','cp949'):
        try:
            content=data.decode(candidate)
            encoding=candidate
            break
        except UnicodeDecodeError:
            pass
    if encoding is None:
        return {'status':'unknown_encoding_no_rows_emitted'}
    reader=csv.DictReader(io.StringIO(content))
    fields=reader.fieldnames
    required=('승차일시','하차일시','승차역','하차역')
    if not all(field in fields for field in required):
        return {'status':'unexpected_schema_no_rows_emitted','fieldnames':fields,'encoding':encoding}
    count=pair_nonblank=pair_usable=0
    dates=collections.Counter()
    miss=collections.Counter()
    invalid_time=collections.Counter()
    multi=collections.Counter()
    passenger_sum=0
    code_counts=collections.Counter()
    identity_fields=('카드구분','교통카드구분','카드거래횟수','단말기거래횟수')
    identity_values={field:set() for field in identity_fields}
    identity_blank=collections.Counter()
    identity_missing=collections.Counter()
    event_quality={}
    for row in reader:
        if not any((value or '').strip() for value in row.values() if isinstance(value,str)):
            continue
        count+=1
        vals={field:(row.get(field) or '').strip() for field in required}
        event=(row.get('승차구분') or '').strip()
        event_stats=event_quality.setdefault(event,{'rows':0,'fields':{field:{'nonblank':0,'nonmissing_or_nonzero':0,'missing_or_zero_candidate':0} for field in required}})
        event_stats['rows']+=1
        for field in required:
            event_stats['fields'][field]['nonblank']+=bool(vals[field])
            event_stats['fields'][field]['nonmissing_or_nonzero']+=not missing(vals[field])
            event_stats['fields'][field]['missing_or_zero_candidate']+=missing(vals[field])
        for field in identity_fields:
            value=(row.get(field) or '').strip()
            if value: identity_values[field].add(value)
            else: identity_blank[field]+=1
            if missing(value): identity_missing[field]+=1
        if all(vals.values()): pair_nonblank+=1
        valid_times={}
        for field in required:
            if missing(vals[field]): miss[field]+=1
        for field in ('승차일시','하차일시'):
            raw=vals[field]
            digits=re.sub(r'\D','',raw)
            parsed=None
            for fmt,length in (('%Y%m%d%H%M%S',14),('%Y%m%d%H%M',12)):
                if len(digits)==length:
                    try:
                        parsed=dt.datetime.strptime(digits,fmt)
                    except ValueError:
                        pass
            valid_times[field]=parsed
            if not missing(raw) and parsed is None: invalid_time[field]+=1
        if all(not missing(value) for value in vals.values()) and all(valid_times.values()): pair_usable+=1
        day=re.sub(r'\D','',str(row.get('운행일자','')))
        if len(day)==8:
            try:
                dt.datetime.strptime(day,'%Y%m%d')
                dates[day]+=1
            except ValueError: pass
        raw=str(row.get('승차총승객수','')).strip().replace(',','')
        try:
            people=float(raw)
            if people.is_integer() and people>=0:
                people=int(people)
                passenger_sum+=people
                multi['zero' if people==0 else 'one' if people==1 else 'more_than_one']+=1
            else: multi['invalid']+=1
        except ValueError: multi['missing_or_invalid']+=1
        code_counts['승차구분:'+str(row.get('승차구분','')).strip()]+=1
    provenance=[field for field in fields if any(word in field for word in ('추정','보정','원태그','가공','실측'))]
    return {'status':'aggregate_quality_computed','encoding':encoding,'row_count':count,'column_count':len(fields),'fieldnames':fields,
            'operation_date_min':min(dates) if dates else None,'operation_date_max':max(dates) if dates else None,'operation_date_unique_count':len(dates),'rows_with_parseable_operation_date':sum(dates.values()),
            'same_row_four_pair_fields_nonblank':pair_nonblank,'same_row_four_pair_fields_nonblank_rate':pair_nonblank/count if count else None,
            'same_row_four_pair_fields_nonmissing_and_parseable_times':pair_usable,'same_row_four_pair_fields_usable_rate':pair_usable/count if count else None,
            'missing_or_zero_sentinel_counts':dict(miss),'nonmissing_unparseable_time_counts':dict(invalid_time),
            'passenger_field_categories_across_event_rows':dict(multi),'passenger_field_sum_across_event_rows_not_riders':passenger_sum,
            'boarding_event_code_counts':dict(code_counts),'explicit_provenance_field_names':provenance,
            'card_identifier_values_emitted':False,'person_unique_key_definition':'unconfirmed; 카드구분 is not assumed to identify one actual person',
            'pair_semantics':'same-row field completeness only; zero completeness can reflect separate boarding/alighting event rows, not a failed acquisition; cross-event linkage is unconfirmed',
            'event_counts_are_not_unique_people':True,
            'event_field_quality':event_quality,
            'linkage_field_quality':{field:{'nonblank_distinct_value_count':len(identity_values[field]),'blank_count':identity_blank[field],'missing_or_zero_candidate_count':identity_missing[field]} for field in identity_fields},
            'linkage_definition_limit':'Official definitions do not guarantee persistent card/person/trip identity for these fields; no cross-event pairing using card category, terminal transaction count or vehicle key was performed',
            'raw_tag_vs_imputed':'unconfirmed unless provider supplies additional definitions'}

def main():
    ROOT.mkdir(parents=True,exist_ok=True)
    (ROOT/'.gitignore').write_text('private/\n',encoding='utf-8')
    if '--offline' in sys.argv:
        result=json.loads((ROOT/'evidence.json').read_text(encoding='utf-8'))
        result['quality']=quality((ROOT/'../../../../private/교통카드_영천시_공개예시/original.csv').read_bytes())
        result['verified_utc']=utc()
        (ROOT/'evidence.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8')
        print(json.dumps({'status':result.get('status'),'quality':result['quality']},ensure_ascii=True))
        return
    result={'scope':'Yeongcheon July2023 independent method example, NOT H404, not personal unique-rider reconstruction','source_page':PAGE,
            'license_as_published':'KOGL Type4: attribution, non-commercial, no derivatives; preserve original source bytes privately; no row-level redistribution',
            'application_submitted':False,'login_used':False,'H404_records_acquired':0}
    page=get(PAGE,'source_page.html',5_000_000)
    if page is None: return
    html=page.decode('utf-8')
    get('https://www.data.go.kr/js/biz/datset/script_fileDetail.js','official_file_detail.js',2_000_000)
    match=re.search(r"fn_fileDataDown\(\s*'15127685'\s*,\s*'([^']+)'\s*,\s*'([^']*)'\s*,\s*'([^']+)'\s*,\s*'([^']+)'",html)
    if not match:
        result['status']='download_button_not_found_no_workaround'
    else:
        detail,atch,sn,hist=match.groups()
        params={'publicDataPk':'15127685','publicDataDetailPk':detail,'atchFileId':atch,'fileDetailSn':sn,'publicDataTyCode':'PR0051'}
        meta=get('https://www.data.go.kr/tcs/dss/selectFileDataDownload.do?'+urllib.parse.urlencode(params),'download_metadata.json',5_000_000)
        if meta:
            info=json.loads(meta.decode('utf-8'))
            result['download_metadata_status']=info.get('status')
            if info.get('status') is True and info.get('atchFileId'):
                download='https://www.data.go.kr/cmm/cmm/fileDownload.do?'+urllib.parse.urlencode({'atchFileId':info['atchFileId'],'fileDetailSn':info['fileDetailSn']})
                raw=get(download,'../../../../private/교통카드_영천시_공개예시/original.csv')
                if raw:
                    result['source_file_metadata']=info.get('dataSetFileDetailInfo')
                    result['quality']=quality(raw)
                    result['status']='public_original_downloaded_aggregates_only'
                else: result['status']='csv_not_saved_check_manifest'
            else: result['status']='public_download_not_allowed_no_bypass'
        else: result['status']='download_metadata_failed_no_bypass'
    result['verified_utc']=utc()
    (ROOT/'evidence.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8')
    print(json.dumps({'status':result.get('status'),'quality':result.get('quality')},ensure_ascii=True))

if __name__=='__main__': main()
