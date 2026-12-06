# 만세구 횡단보도 및 교통신호

후속 수집으로 [경기도 도로대장 신호등 7,612행과 화성시 원장 접근 검증](../../safety_inventory_20261126/signals/README.md)을 추가했습니다. 도로대장 자료는 좌표와 시군 구분이 없어 화성시·만세구 위치가 확정되지 않았으며, 화성시 자체 신호등 시설대장의 실제 행은 미확보입니다.

2026년 11월 26일 화성시의 2023년 2월 10일 횡단보도 원본을 다시 내려받았습니다. 583,772바이트이며 기존 보관본과 SHA-256이 일치합니다. [화성시 자료 설명](https://www.data.go.kr/data/15112306/fileData.do) · [공식 원본 다운로드](https://www.data.go.kr/cmm/cmm/fileDownload.do?atchFileId=FILE_000000003507613&fileDetailSn=1) · [다시 받은 EGG](hwaseong_crosswalks_20230210.egg)

| 자료 | 범위와 사용 조건 |
| --- | --- |
| [화성시 공식 횡단보도 면](manse_gu_official_crosswalks_20230210.geojson) | 화성시 5,822개 도형 중 2026-10-01 만세구 경계에 닿는 2,462개입니다. 경계와 교차하는 원래 폴리곤과 `FTR_IDN` 등 속성을 보존합니다. 고유 `FTR_IDN`은 2,425개입니다. 이용허락범위 제한 없음으로 고지되어 있습니다. |
| [OSM 신호 태그 점](manse_gu_osm_traffic_signals_20261123.geojson) | `highway=traffic_signals` 노드 51개입니다. OSM 교차로 또는 접근 방향의 모델링 방식에 따라 한 교차로에 여러 노드가 있을 수 있습니다. |
| [OSM 횡단 지점](manse_gu_osm_crossings_20261123.geojson) · [신호 명시 횡단 지점](manse_gu_osm_signalized_crossings_20261123.geojson) | `highway=crossing` 노드 175개와 그중 신호가 명시된 12개입니다. 같은 시설을 OSM 노드와 시 자료 폴리곤으로 표현할 수 있어 집계 시 중복될 수 있습니다. |
| [화성특례시 ITS 스마트교차로](manse_gu_hscity_its_smart_intersections.geojson) · [화성시 응답 원본](hwaseong_its_smart_intersections.source.json) | 2026-11-26 공개 응답의 화성시 목록 226개 중 만세구 69개입니다. ID·명칭·위경도를 있는 그대로 보존했습니다. 스마트교차로 등록 지점만 포함합니다. [화성특례시 교통정보센터](https://its.hscity.go.kr/) · [공개 JSON](https://its.hscity.go.kr/v1/hsits/sints) |

GeoJSON은 WGS 84 경도·위도 순서이며 만세구 경계 판정과 직선거리에는 EPSG:5179를 사용합니다. OSM 자료는 Geofabrik에 보관된 2026-11-23 21:21:17 UTC 전국 스냅샷에서 추렸습니다. 노드 개수와 현장에서 확인한 물리 신호기 대수는 다를 수 있습니다. © OpenStreetMap contributors, ODbL 1.0. [스냅샷과 해시](../../../osm/README.md) · [OSM 이용 조건](https://www.openstreetmap.org/copyright) · [만세구 경계](../../../geography/manse_gu_boundary_2026-10-01.geojson) · [시설 수와 정류장 거리 검증](validation.json)

바이오단지종점의 두 정류장에서 각각 500m 이내에 화성시 횡단보도 도형 49개가 있습니다. 폴리곤까지의 가장 짧은 직선거리는 정류장 `233000297`에서 30.7m, `233000295`에서 37.9m입니다. 두 정류장 모두 반경 500m 안에 OSM의 횡단보도 노드, 교통신호 노드 또는 시 ITS 스마트교차로가 기록돼 있지 않습니다. [정류장 좌표와 현장조사 후보](../../field/field_survey_sites.csv) · [거리와 개수](validation.json)

2021년 화성시 신호등 공개 자료 ID 15093530의 상세 페이지는 404를 반환했고 공식 첨부 주소는 HTTP 200에 본문 0바이트를 반환했습니다. 경기데이터드림 신호등 표준 CSV의 직접 요청은 접속 정책 안내 HTML을 반환했습니다. 현행 화성시 신호등 위치대장이나 실제 보행신호 주기는 확보하지 못했습니다. [화성시 과거 첨부 링크](https://www.data.go.kr/cmm/cmm/fileDownload.do?atchFileId=FILE_000000002470568&fileDetailSn=1&insertDataPrcus=N) · [경기데이터드림 신호등 현황](https://data.gg.go.kr/portal/data/service/selectServicePage.do?infId=4F8JEQHOXFJX85L7XRAG26921025&infSeq=1) · [전국신호등표준데이터](https://www.data.go.kr/data/15028198/standard.do)

프로젝트 루트에서 `python data/followup/three_d_source_20261126/traffic/build_traffic.py`로 공식 원본의 EGG CRC, 공간 추출과 정류장 반경 결과를 재검증할 수 있습니다.
