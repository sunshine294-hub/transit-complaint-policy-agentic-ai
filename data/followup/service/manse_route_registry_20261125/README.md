# 만세구 버스 노선·경유 정류소와 예정 시각 자료

2026년 11월 25일 GBIS 공개 XLSX 3개와 만세구 경유 후보 157개의 모바일 노선 상세·경유 순서 응답 314건을 확보했습니다. 모바일 `adminName` 기준 화성시 관할 140개, 그 외 관할 17개입니다. [GBIS 다운로드](https://www.gbis.go.kr/) · [파일 크기·SHA-256·생성시각](gbis_download_comparison.json) · [수집 검증](verification.json)

## 공식 전체 목록

| 신규 원본 | 읽어 확인한 범위 |
| --- | --- |
| [노선 현황 XLSX](GGD_RouteInfo_M.xlsx) | 3,707행, 고유 노선 ID 3,064개 |
| [노선 경유 정류소 XLSX](GGD_RouteStationInfo_M.xlsx) | 경유 순번 198,328행 |
| [정류소 위치 XLSX](GGD_StationInfo_M.xlsx) | 정류소 ID 43,331개 |

원본 3개의 ZIP 내부 CRC를 확인했습니다. 파일 내부 생성시각은 2026-11-25 06:00 KST 무렵입니다. 11월 24일 확보본과 비교해 경유 순번·정류소가 각각 4건 늘었습니다. 두 시점 모두 만세구 안에서 구내 정류소가 연결된 노선 ID는 157개입니다.

## 만세구 157개 노선

- [공개 모바일 응답 JSONL](gbis_manse_route_registry.source.jsonl)에는 요청별 URL·응답 시각·HTTP 상태와 JSON 본문이 있습니다. 157개의 노선 상세와 157개의 경유 목록 응답에 행이 있습니다. [H404 모바일 노선 상세](https://m.gbis.go.kr/api/routeDetail?routeId=233000378) · [H404 모바일 경유 목록](https://m.gbis.go.kr/api/routeStations?routeId=233000378)
- [노선별 조회·매칭 검증 CSV](manse_route_coverage.csv)와 [경유 순번 CSV](manse_route_stations.csv)에서 노선 ID·정류소 ID·경유 순번 12,650개를 확인할 수 있습니다. 모바일과 11월 25일 XLSX의 157개 노선 전체가 이 키에서 일치합니다. 동일 노선 내 순번 중복은 없습니다.
- 공개 노선 XLSX에서 메타데이터와 연결되지 않던 두 노선은 모바일에서 8835 `241003550` 및 8822 `241003980`로 확인됐습니다. 경기도 관할 대원고속 공항버스입니다. 각 59개·50개 경유 순번을 확보했으며 두 노선의 `pastFlag`는 `N`입니다. [8835 모바일 상세](https://m.gbis.go.kr/api/routeDetail?routeId=241003550) · [8822 모바일 상세](https://m.gbis.go.kr/api/routeDetail?routeId=241003980)

### 구내 경유 순번 판정

같은 2026-10-01 만세구 읍면동 경계를 적용했습니다. 기존 [운행이력 조회의 XLSX 기반 목록](../manse_all_routes_20261125/route_station_sequences.csv)과 이번 모바일 목록의 전체 12,650개 키가 같습니다. 기존 정류소 XLSX 좌표로 구내에 포함된 7,973개는 모바일 좌표에서 모두 유지됩니다. 모바일 좌표의 구내 판정에서 추가된 78개는 33개 노선에 걸쳐 있습니다. 78개 모두 정류소 XLSX에서 좌표가 확인되지 않으며, 노선경유 XLSX에서는 `(미정차)`, 모바일에서는 `(경유)`가 표시됩니다. [차집합 CSV](manse_district_scope_differences.csv) · [범위 검증](district_scope_validation.json)

`manse_route_stations.csv`의 `mansegu_candidate_stop=1`은 모바일 좌표가 구내이고 같은 모바일 응답의 이름에 `미정차`·`미운행`이 없는 행 8,051개입니다. 이 분류에는 위 통과점 78개가 들어갑니다. 승하차 자료와 연결할 때는 7,973개 구내 정류소 범위를 사용하고 각 행의 정차 조건을 별도로 확인해야 합니다.

## 예정 시각 자료

- [모바일 종점 운행 요약 157행](manse_route_terminal_service.csv)은 방향별 평일·주말·토요일·일요일 첫차·막차와 배차를 담습니다. 방향별 첫·막차 네 필드에 모두 유효한 0이 아닌 시각 표기가 있는 노선은 평일 131개, 토요일과 일요일 각 128개, 주말 통합 64개입니다. 빈 값과 0 표기의 운행 여부 의미는 제공처 확인이 필요합니다. [GBIS 노선정보 필드 명세](https://gbis.go.kr/gbis2014/publicService.action?cmd=mBusRouteInfo)
- [예정 시각 제공원과 노선 ID 대조](manse_schedule_source_coverage.csv)에서 화성시 11월 10일 XLSX의 번호·운수사·양 기종점과 엄격 일치한 130개 노선을 표시했습니다. 화성시 광역·시내 자료는 235행에 평일·토요일·일요일·공휴일을 구분하고, 마을버스 자료는 173행에 평일·주말을 구분합니다. 기존 GBIS 화성 페이지에서 ID로 직접 확인된 노선은 시내 52개와 마을 80개입니다. [시청 게시글 목록](https://www.hscity.go.kr/www/user/bbs/BD_selectBbsList.do?q_bbsCode=1162) · [기존 원본](../../../transit/README.md) · [예정 시각 출처 검증](schedule_source_validation.json)
- KTDB 자료에서는 157개 중 GBIS ID가 일치하는 68개 노선의 만세구 정차 시각 50,653행을 찾아 연결했습니다. 기준은 2025년 3월 평일 하루이고 정류소 시각 구축에 주행·정차 모형이 포함됩니다. [기존 KTDB 원본·범위](../README.md)
- 시청의 [8822 시각표 원본](hwaseong_airport_8822_timetable.source.pdf)과 [8835 시각표 원본](hwaseong_airport_8835_timetable.source.pdf)을 저장했습니다. 8822는 방향별 각 7회차, 8835는 방향별 각 3회차의 정류소 시각이 표시됩니다. 두 파일의 PDF 생성 메타데이터는 2025-01-14입니다. 본문에서 시행일 및 요일 구분을 확인하지 못했고, 안중 평일 첫차 표기는 현재 GBIS와 차이가 있습니다. 8822는 PDF 04:50 및 GBIS 04:30, 8835는 PDF 05:30 및 GBIS 05:03입니다. [시청 공항버스 안내](https://www.hscity.go.kr/www/partInfo/trnsportEnvrn/trnsportInfo.jsp) · [원본 다운로드 검증](airport_timetable_sources.json)

157개 전체의 현행 회차별 중간 정류소 예정 시각을 한꺼번에 제공하는 공개 원본은 이번에 확인하지 못했습니다. 운영사 게시표는 적용일과 정류소 범위를 확인해 해당 노선에 연결할 수 있습니다.

같은 폴더의 `collect_registry.py`를 인수 없이 실행하면 보관된 원본으로 노선 목록을 다시 생성합니다. `--fetch`는 빠진 공식 모바일 응답을 요청합니다. `audit_schedule_sources.py`, `compare_service_scope.py`는 각각 정적 시간표 범위와 구내 판정 차이를 재검사합니다.
