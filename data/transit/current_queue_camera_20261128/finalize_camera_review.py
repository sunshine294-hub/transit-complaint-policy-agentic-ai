"""Record manual scene/occlusion review without inferring missing queue counts."""
import hashlib,json
from pathlib import Path
HERE=Path(__file__).resolve().parent
probe=json.loads((HERE/'public_camera_probe.json').read_text(encoding='utf-8'))
assessments=[]
for sequence,caption,finding in [
    ('20','C-31 남양LH10단지앞사거리','우하단 쉼터 형태의 구조물이 일부 보이지만 화면 하단·우측 장비에 대기영역 일부가 가립니다. 사람처럼 보이는 형체도 있어 0명이라고 판정할 수 없습니다. H404 정류장표지와 정확한 승차영역·방향이 검증되지 않았습니다.'),
    ('15','CCTV-26 기업은행사거리','도로와 보도가 보이나 H404 정류장표지·승차방향·대기영역 전체를 확인하지 못했습니다. 주변 보행자를 특정 노선의 대기자로 분류할 수 없습니다.')]:
    prefix='stop_'+sequence+'_public'
    capture=json.loads((HERE/(prefix+'_capture_verification.json')).read_text(encoding='utf-8'))
    frame=HERE/(prefix+'_frame.png')
    assert capture['status']=='frame_acquired'
    assert hashlib.sha256(frame.read_bytes()).hexdigest()==capture['frame_sha256']
    assessments.append({'stop_sequence':int(sequence),'station_id':capture['camera']['station_id'],'station_name':capture['camera']['station_name'],
        'camera_id':capture['camera']['camera_id'],'official_camera_name':capture['camera']['camera_name'],'visually_checked_caption':caption,
        'camera_caption_matches_official_location':True,'straight_line_distance_m':float(capture['camera']['distance_metres']),
        'frame_file':frame.name,'retrieved_at_kst':capture['retrieved_at_kst'],'camera_frame_timestamp':None,
        'source_frame_time_verified':False,'stop_direction_verified':False,'entire_waiting_area_visible':False,
        'visible_people_count':None,'people_in_verified_stop_waiting_roi':None,'h404_waiting_people':None,
        'status':'not_measurable_from_public_frame','manual_visual_review':finding})
bukyang=json.loads((HERE/'public_frame_capture_verification.json').read_text(encoding='utf-8'))
frame=HERE/'bukyang_public_frame.png'
assert hashlib.sha256(frame.read_bytes()).hexdigest()==bukyang['frame_sha256']
report={'status':'completed_without_verified_queue_count','public_only':True,'security_camera_access_attempted':False,
    'fresh_hwaseong_camera_list_count':probe['hwaseong_camera_count'],'camera_reviews':assessments,
    'bukyang_camera_mapping':{'camera_id':61,'official_location':'남양읍 북양리 546-11 (북양교차로)','visually_checked_caption':'CCTV-61 북양교차로',
        'name_matches':True,'h404_nearby_stop_sequence':96,'h404_nearby_stop_name':'북양교차로','h404_waiting_people':None,
        'alternative_name_yangno3ri_used':False,'reason':'정확한 정류장 승차영역·방향과 화면 대응을 확인하지 못했습니다.'},
    'priority_stop_status':{'양노리입구_28':'nearest listed public camera 580.3m; waiting ROI not verified',
        '양노리입구_95':'nearest listed public camera 559.5m; waiting ROI not verified',
        '바이오단지종점_1_124':'nearest listed public cameras 6134.6m and 6114.7m; no stop view verified',
        '수원역환승센터6승강장_61':'official public HTTP CCTV page acquired, but bay 6 view not verified; no queue measurement'},
    'current_h404_waiting_people':None,'zero_imputation_applied':False,
    'freshness_note':'Acquisition/server HTTP time does not establish the actual camera capture time; no image timestamp or HLS PROGRAM-DATE-TIME was verified.',
    'counts_note':'Visible pedestrians, people inside a confirmed waiting ROI, and H404-specific queue are different quantities. None has a verified full-scene count here.',
    'stop_after_three_public_camera_views':True,'frame_file_hashes':{p.name:hashlib.sha256(p.read_bytes()).hexdigest() for p in HERE.glob('*frame.png')}}
(HERE/'camera_queue_verification.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
assert all(r['h404_waiting_people'] is None and r['visible_people_count'] is None for r in assessments)
print(json.dumps(report,ensure_ascii=True))
