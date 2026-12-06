# 만세구 3D 지도와 도로시설 자료

2026년 11월 26일 화성시 전체 2024년 연속수치지형도로 [만세구 전역 5m 격자 DEM](terrain/manse_dem_5m/README.md)을 생성했습니다. 구 내부 18,759,810셀이 모두 유효하며, 해안 0.224%의 외삽 셀은 지원 마스크로 구분했습니다.

2026년 11월 26일에 확보한 자료입니다. 시설 위치는 2026년 10월 1일 기준 [만세구 경계](../../geography/manse_gu_boundary_2026-10-01.geojson)와 대조했습니다. GeoJSON의 좌표는 WGS 84이며 경도, 위도 순서입니다.

| 자료 | 바로 쓰는 파일 | 확인 범위 |
| --- | --- | --- |
| 건물과 등록 높이·층수 | [만세구 건물·표제부 결합 GeoJSON.GZ](buildings/manse_gu_buildings_with_register.geojson.gz) · [건축물대장 표제부 CSV](buildings/manse_gu_building_register_title_202610.csv) · [바이오단지종점 500m GeoJSON](buildings/bio_valley_buildings_within_500m.geojson) · [원본·검증](buildings/README.md) | 행정코드 기준 외곽선 87,204개입니다. 건축HUB 2026년 10월 표제부 76,804행 중 주소와 지번을 기준으로 외곽선에 연결한 등록 높이는 23,426개입니다. 공간자료와 대장의 층수 불일치도 별도 필드에 남겼습니다. |
| 지표면 표고 | [만세구 GEDTM30 GeoTIFF](terrain/manse_gu_gedtm30_source_window.tif) · [표고 원본·검증](terrain/README.md) | 구 전체와 1km 완충 범위를 포함합니다. 약 30m 해상도이며 바이오단지종점 두 위치의 모델 표고는 3.2m입니다. Copernicus GLO-30 원본 타일과 표면고도 참고본도 있습니다. |
| 횡단보도 | [화성시 시설대장 기반 GeoJSON](traffic/manse_gu_official_crosswalks_20230210.geojson) · [횡단보도 원본·검증](traffic/README.md) | 2023년 2월 10일 기준. 만세구 경계와 교차하는 폴리곤 2,462개, 고유 관리번호 2,425개입니다. OSM 횡단점 175개는 별도 파일입니다. |
| 신호등·스마트교차로 | [OSM 신호 태그 GeoJSON](traffic/manse_gu_osm_traffic_signals_20261123.geojson) · [화성시 스마트교차로 GeoJSON](traffic/manse_gu_hscity_its_smart_intersections.geojson) | 2026년 11월 23일 OSM 신호 태그 노드 51개와 화성시 ITS 공개 스마트교차로 69개입니다. 신호가 명시된 OSM 횡단점 12개도 별도로 저장했습니다. |
| 교통관제 CCTV | [GeoJSON](cctv/manse_gu_its_cctv.geojson) · [CSV](cctv/manse_gu_its_cctv.csv) · [CCTV 원본·검증](cctv/README.md) | 2026년 11월 26일 수집한 화성시 ITS 목록 114개 중 만세구 안의 37개 지점입니다. |
| 방범 CCTV 추가 확보 | [별도 확보 결과](../safety_inventory_20261126/README.md) · [만세구 CSV](../safety_inventory_20261126/cctv/manse_gu_security_cctv_20260201.csv) · [좌표별 GeoJSON](../safety_inventory_20261126/cctv/manse_gu_security_cctv_20260201_coordinate_groups.geojson) | 2026-02-01 기준 방범 목적 5,455행, 고유좌표 2,502개입니다. 장비 고유 ID가 없어 물리 카메라·설치장소 수와 구분합니다. |

바이오단지종점 `60023`을 중심으로 500m 안에 교차하는 건물 외곽선은 230개입니다. 29개를 유일한 건축물대장 표제부와 연결해 양의 등록 높이를 확인했습니다. 230개 모두 공간자료에 양의 지상층수 값이 있습니다. `60022`와 `60023` 각각의 500m 반경에는 2023년 화성시 횡단보도 도형이 49개씩 걸칩니다. 두 반경이 겹치므로 49개씩 더해 시설 수를 계산할 수 없습니다. [건물 결합 검증](buildings/buildings_validation.json) · [횡단보도 검증](traffic/validation.json)

기존 3D 지도의 도로·보행로는 [2026년 11월 23일 OSM 원본과 추출본](../../osm/README.md)에 있습니다. 화면에 쓰는 [500m 격자](../../../vulnerability_map/output/cells.geojson)와 [정류장 위치](../../../vulnerability_map/output/stops.geojson)도 프로젝트에 있습니다.

사용자가 내려받은 국토지리정보원 2025년 남양 도엽 DEM도 [검증해 저장했습니다](terrain/README.md#국토지리정보원-dem). 실제 해상도는 90m이며 만세구 면적의 약 75.25%와 바이오단지종점 두 곳을 포함합니다. 바이오단지 주변 2025년 네 도엽을 보관하고, 별도로 확보한 화성시 전체 2024년 연속수치지형도로 [만세구 전역 5m DEM](terrain/manse_dem_5m/README.md)을 생성했습니다. 해안 0.224%는 최근접 원천 높이로 외삽해 지원 마스크에 표시했습니다. 보도 경사와 승강장 단차를 확인하려면 더 세밀한 자료가 필요합니다. 화성시 자체 신호등 시설대장 실제 행은 미확보입니다. 방범 CCTV 표준자료는 후속 수집으로 확보했으며, [별도 결과](../safety_inventory_20261126/README.md)에 기준일과 누락 좌표를 기록했습니다. 자료별 접근 결과와 재현 방법은 각 폴더에 기록했습니다. [국토지리정보원 DEM](https://www.data.go.kr/data/15059920/fileData.do)
