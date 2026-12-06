"""Fetch one public day archive privately; inspect metadata without printing card rows."""
from pathlib import Path
from datetime import datetime, timezone
import hashlib, json, time, urllib.request, zipfile, shutil

BASE=Path(__file__).resolve().parent
PRIVATE=BASE.parents[3]/'private'/'교통카드_개인승하차_서울TAIMS'  # data/private, Git·공유 제외
URL='https://t-data.seoul.go.kr/dataprovide/download.do?id=16224'
EXPECTED=408734680

def main():
    PRIVATE.mkdir(parents=True,exist_ok=True)
    report={'url':URL,'target_date':'2026-11-14','collected_utc':datetime.now(timezone.utc).isoformat(),'expected_bytes_from_head':EXPECTED,'source_script_sha256':hashlib.sha256(Path(__file__).read_bytes()).hexdigest()}
    target=PRIVATE/'TAIMS_20261118_20261114.zip'
    started=time.monotonic()
    try:
        if shutil.disk_usage(PRIVATE).free<2*1024**3:
            raise RuntimeError('less than 2 GiB free space; download not started')
        if target.exists() and target.stat().st_size==EXPECTED:
            report['download_action']='reused same-sized local archive; recomputed SHA256 and ZIP check'
        else:
            req=urllib.request.Request(URL,headers={'User-Agent':'Mozilla/5.0 (public research metadata validation)'})
            with urllib.request.urlopen(req,timeout=30) as response:
                report.update(http_status=response.status,final_url=response.url,content_type=response.headers.get('Content-Type'),content_length=response.headers.get('Content-Length'))
                if response.status!=200 or 'zip' not in response.headers.get('Content-Type','').lower():
                    raise RuntimeError('unexpected status or content type; archive not downloaded')
                received=0
                with target.open('wb') as out:
                    while True:
                        if time.monotonic()-started>300:
                            raise TimeoutError('five-minute download budget exceeded')
                        chunk=response.read(1024*1024)
                        if not chunk: break
                        received+=len(chunk)
                        if received>EXPECTED:
                            raise RuntimeError('download larger than verified HEAD length')
                        out.write(chunk)
            report['download_action']='streamed public unauthenticated archive to private folder'
        size=target.stat().st_size
        report['bytes']=size
        if size!=EXPECTED: raise RuntimeError('archive size differs from verified HEAD')
        hasher=hashlib.sha256()
        with target.open('rb') as stream:
            for chunk in iter(lambda:stream.read(1024*1024),b''): hasher.update(chunk)
        report['sha256']=hasher.hexdigest()
        with zipfile.ZipFile(target) as archive:
            report['members']=[{'name':info.filename,'compressed_bytes':info.compress_size,'uncompressed_bytes':info.file_size,'crc32':f'{info.CRC:08x}'} for info in archive.infolist()]
            corrupt=archive.testzip()
            report['zip_crc_status']='PASS' if corrupt is None else 'FAIL'
            report['corrupt_member']=corrupt
            if corrupt is None:
                info=archive.getinfo('VW_KSCC_DO_CARD.csv')
                if info.file_size>2*1024**2: raise RuntimeError('unexpected route reference size')
                ref_body=archive.read(info)
                (BASE/'tdata_20261114_route_reference.source.csv').write_bytes(ref_body)
                report['route_reference_source']={'member':info.filename,'bytes':len(ref_body),'sha256':hashlib.sha256(ref_body).hexdigest()}
        report['status']='archive_downloaded_and_metadata_checked' if report['zip_crc_status']=='PASS' else 'failed_zip_crc'
    except Exception as exc:
        report.update(status='incomplete',error_type=type(exc).__name__,error=str(exc),partial_bytes=target.stat().st_size if target.exists() else 0)
    report['elapsed_seconds']=round(time.monotonic()-started,3)
    (BASE/'tdata_archive_inspection.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
    print(json.dumps({k:v for k,v in report.items() if k!='members'},ensure_ascii=False))
    for item in report.get('members',[]): print(json.dumps(item,ensure_ascii=False))

if __name__=='__main__': main()
