"""Fetch one explicitly public Hwaseong traffic camera segment and frame."""
import hashlib,json,shutil,subprocess,sys,csv
from datetime import datetime,timedelta,timezone
from pathlib import Path
from urllib.parse import urljoin
import requests,truststore
HERE=Path(__file__).resolve().parent
truststore.inject_into_ssl()
probe=json.loads((HERE/'public_camera_probe.json').read_text(encoding='utf-8'))
camera=next(c for c in probe['nearest_cameras'] if c['stop_sequence']=='28')
prefix='bukyang_public'
if len(sys.argv)>1:
    sequence=sys.argv[1]
    with (HERE.parents[2]/'data/transit/current_queue_sources_20261128/h404_nearest_public_traffic_camera.csv').open(encoding='utf-8-sig') as f:
        stop=next(r for r in csv.DictReader(f) if r['station_sequence']==sequence)
    cams=json.loads((HERE/'hwaseong_public_cctv.source.json').read_text(encoding='utf-8'))
    c=next(c for c in cams if str(c['cctvId'])==stop['nearest_cctv_id'])
    camera={'stop_sequence':sequence,'station_id':stop['station_id'],'station_name':stop['station_name'],'stop_lon':stop['station_x'],'stop_lat':stop['station_y'],
            'camera_id':c['cctvId'],'camera_name':c['facLocation'],'camera_lon':c['gisPosx'],'camera_lat':c['gisPosy'],'distance_metres':stop['straight_line_distance_m'],
            'public_hls_url':c['hlsAddrHp'],'field_of_view_verified':False,'h404_waiting_people':None}
    prefix='stop_'+sequence+'_public'
url=camera['public_hls_url']; report={'camera':camera,'retrieved_at_kst':datetime.now(timezone(timedelta(hours=9))).isoformat(),'status':'not_acquired','h404_waiting_people':None,'visible_people_count':None,'source_frame_time_verified':False,'field_of_view_verified':False}
try:
    session=requests.Session()
    playlist=session.get(url,timeout=(7,18));playlist.raise_for_status()
    if not playlist.text.startswith('#EXTM3U'):raise ValueError('Not HLS playlist')
    (HERE/(prefix+'_playlist.source.m3u8')).write_bytes(playlist.content)
    entries=[line.strip() for line in playlist.text.splitlines() if line.strip() and not line.startswith('#')]
    if not entries:raise ValueError('No HLS entries')
    target=urljoin(url,entries[-1])
    if '.m3u8' in target:
        variant=session.get(target,timeout=(7,18));variant.raise_for_status()
        (HERE/(prefix+'_variant.source.m3u8')).write_bytes(variant.content)
        entries=[line.strip() for line in variant.text.splitlines() if line.strip() and not line.startswith('#')]
        target=urljoin(target,entries[-1])
    segment=session.get(target,timeout=(7,18));segment.raise_for_status()
    if len(segment.content)>20000000:raise ValueError('Segment exceeds bounded capture size')
    path=HERE/(prefix+'_segment.source.ts');path.write_bytes(segment.content)
    frame=HERE/(prefix+'_frame.png')
    command=[shutil.which('ffmpeg'),'-hide_banner','-loglevel','error','-i',str(path),'-frames:v','1','-y',str(frame)]
    run=subprocess.run(command,capture_output=True,text=True,timeout=20)
    if run.returncode:raise ValueError('Frame decode failed: '+run.stderr[:200])
    report.update(status='frame_acquired',segment_url=target,segment_bytes=len(segment.content),segment_sha256=hashlib.sha256(segment.content).hexdigest(),
                  playlist_http_date=playlist.headers.get('Date'),playlist_last_modified=playlist.headers.get('Last-Modified'),
                  frame_sha256=hashlib.sha256(frame.read_bytes()).hexdigest(),
                  playlist_program_date_time=[line for line in playlist.text.splitlines() if line.startswith('#EXT-X-PROGRAM-DATE-TIME')])
except Exception as exc:report['error']=f'{type(exc).__name__}: {exc}'
(HERE/('public_frame_capture_verification.json' if prefix=='bukyang_public' else prefix+'_capture_verification.json')).write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(report,ensure_ascii=True))
