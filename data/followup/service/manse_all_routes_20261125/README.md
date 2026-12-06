# 만세구 경유 노선 정류소 운행이력

## 토요일·일요일·화요일 동일 범위 비교

2026년 11월 25일에 **11월 21일(토)과 22일(일)** 운행기록을 추가로 수집했습니다. 세 날짜의 `노선 ID × 정류소 ID × 경유 순번` 집합을 대조했습니다. 각각 157개 노선, 1,699개 정류소·경유점 ID, 8,051개 경유 순번으로 완전히 일치합니다. 이 집합에는 경유 전용으로 표기된 추가 순번 78개가 포함됩니다. 조회 기준 목록은 11월 25일 모바일 원본입니다. [날짜·노선별 검증 요약](gbis_comparable_service_dates_20261121_22_24.json)

| 운행일 | 조회 순번 | 이벤트 반환 순번 | 결과 없음 | 이벤트 반환 노선 | 도착·출발 이벤트 행 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 11월 21일 토요일 | 8,051 | 7,543 | 508 | 145 | 97,252 |
| 11월 22일 일요일 | 8,051 | 6,916 | 1,135 | 131 | 91,122 |
| 11월 24일 화요일 | 8,051 | 7,797 | 254 | 151 | 109,366 |

주말 조회 16,102개 중 454개는 동일 운행일·노선·정류소·순번의 기존 응답을 재사용했고 15,648개는 새로 요청했습니다. 새 요청 오류는 0건입니다. 코드 4는 반환된 기록이 없다는 뜻입니다. 일요일에 결과 없음이 더 많았으나 결행·정상 운휴·기록 누락의 구분에는 운행계획과 운영 기록이 필요합니다. 이벤트 행은 정류소에서 반환된 기록의 개수이며 한 차량·운행편의 기록이 여러 순번에 걸쳐 나타납니다. 세 날짜 모두 기록이 반환된 동일 6,911개 순번의 이벤트 건수도 검증 요약에서 확인할 수 있습니다.

| 주말 파일 | 원응답 | 이벤트 | 조회 범위·검증 |
| --- | --- | --- | --- |
| 기본 구내 7,973개 순번 × 2일 | [JSONL](gbis_district_2026-11-21_to_2026-11-22.jsonl) | [CSV](gbis_district_2026-11-21_to_2026-11-22.csv) | [순번별 CSV](gbis_district_2026-11-21_to_2026-11-22_coverage.csv) · [건수·SHA-256](gbis_district_2026-11-21_to_2026-11-22_validation.json) |
| 경유 전용 추가 78개 순번 × 2일 | [JSONL](gbis_mobile_delta_2026-11-21_to_2026-11-22.jsonl) | [CSV](gbis_mobile_delta_2026-11-21_to_2026-11-22.csv) | [순번별 CSV](gbis_mobile_delta_2026-11-21_to_2026-11-22_coverage.csv) · [건수·SHA-256](gbis_mobile_delta_2026-11-21_to_2026-11-22_validation.json) |

주말 파일의 운행일 열은 `service_date`입니다. [순번별 검증 코드](validate_slices.py)로 원응답에서 CSV를 재생성하고 [날짜 간 비교 코드](compare_service_dates.py)로 화요일 및 모바일 경유 목록과 대조할 수 있습니다.

요일별 반복 여부를 평가할 4주 구간은 **2026년 10월 28일~11월 24일**입니다. 기존 H404 수원역 표본에서 11월 5~7일은 코드 4였으며, 이 4주 구간의 전역 이력은 아직 확보하지 못했습니다. [공개 조회일 검증](../new_public_20261125/README.md) · [4주 자료 요청안](manse_4week_service_history_request_20261125.md)

## 기존 화요일 자료

2026년 11월 24일 운행일의 GBIS 과거 도착·출발 공개 응답을 11월 25일에 수집했습니다. 만세구에 들어오는 노선 157개의 구내 정류소·경유 순번 8,051개에 대한 두 파일을 보관했습니다. 7,797개 조회에서 109,366개 이벤트가 반환됐고, 254개 조회는 결과 코드 4를 반환했습니다. 신규 요청 7,824개의 요청 오류는 0건입니다. [경기버스정보 과거 도착 안내](https://web1.gg.go.kr/contents/contents.do?ciIdx=987266&menuId=1534111)

| 자료 | 확인 범위 | 파일 |
| --- | --- | --- |
| 기존 만세구 분석 정류소 | 1,670개 ID의 구내 경유 순번 7,973개. 7,719개에서 이벤트 107,818개 반환. 254개는 결과 없음. 227개 조회는 기존 응답 재사용. | [응답 JSONL](gbis_district_2026-11-24.jsonl) · [이벤트 CSV](gbis_district_2026-11-24.csv) · [정류소·순번별 수집 범위](gbis_district_2026-11-24_coverage.csv) · [검증](gbis_district_2026-11-24_validation.json) |
| 최신 모바일에 좌표가 있는 구내 통과점 | 기존 구내 목록과 겹치지 않는 78개 경유 순번. 전부 이벤트 반환, 1,548행. 원 XLSX 명칭은 모두 미정차, 모바일 명칭에는 모두 경유 표기. | [응답 JSONL](gbis_mobile_delta_2026-11-24.jsonl) · [이벤트 CSV](gbis_mobile_delta_2026-11-24.csv) · [조회 범위](gbis_mobile_delta_2026-11-24_coverage.csv) · [검증](gbis_mobile_delta_2026-11-24_validation.json) |
| 노선 및 경유 순번 목록 | 구내를 경유하는 노선 157개의 구내외 경유 순번 전체 12,650개. `in_manse`는 기존 분석 좌표 기준입니다. | [경유 순번 CSV](route_station_sequences.csv) · [범위별 조회 건수](inventory.json) · [최신 모바일 원본](../manse_route_registry_20261125/gbis_manse_route_registry.source.jsonl) · [구내 범위 비교](../manse_route_registry_20261125/manse_district_scope_differences.csv) |

기존 노선 기본표에 있는 155개와 공항버스 8822·8835를 포함했습니다. 수집 날짜에는 151개 노선에서 이벤트가 한 건 이상 반환됐습니다. 화성똑버스03·05·06-1·06-2·06-3 및 50-2의 대상 순번 전부는 결과 코드 4였습니다. 결과 없음의 실제 운행 여부는 미확인입니다. 승차 접근성 계산에는 정차가 확인된 정류소를 사용해야 하며, 모바일 구내 통과점 78개는 위치와 차량 통과를 분석할 때 구분해 사용합니다. [GBIS 공항형 노선 공식 목록](https://www.gbis.go.kr/service/busInfo/outBus.action?cmd=outBusList2)

두 응답 파일의 조회 키 `운행일 × 노선 ID × 정류소 ID × 경유 순번`는 서로 겹치지 않고, 합집합은 11월 25일 [모바일 구내 후보](../manse_route_registry_20261125/manse_route_stations.csv) 8,051개와 완전히 일치합니다. 초기 7,973개 조회에는 기존 조사에서 보유한 227개 응답을 재사용했습니다. 이 중 기존 만세구 표본의 선택 필드만 있는 154개에는 `source_format=selected_fields`가 표시돼 있습니다. 조회 응답과 CSV 전체 행을 대조했고 원 응답과 CSV의 SHA-256을 검증 파일에 기록했습니다. [이전 17일 대표 정류소 이력](../new_public_20261125/README.md)

두 공항버스의 화성특례시 원본 PDF도 저장했습니다. 8822는 양방향 각 7회, 8835는 각 3회가 표기되어 있습니다. PDF 속성의 생성일은 2025-01-14이고 페이지에는 적용 날짜와 요일이 표시되지 않습니다. 안중 첫·막차는 8822 PDF에서 04:50·19:20, GBIS 평일 안내에서 04:30·16:20입니다. 8835는 각각 05:30·20:20 및 05:03·12:50으로 출처가 다릅니다. 적용일은 미확인입니다. [8822 PDF](hwaseong_airport_8822_official.pdf) · [8835 PDF](hwaseong_airport_8835_official.pdf) · [원본 URL과 해시](airport_timetable_sources.json) · [화성시 교통정보](https://www.hscity.go.kr/www/partInfo/trnsportEnvrn/trnsportInfo.jsp) · [GBIS 공항버스 안내](https://www.gbis.go.kr/service/busInfo/airpIncheonBus.action?cmd=airpIncheon)

[범위 산정](inventory.py), [수집](collect_slices.py), [검증](validate_slices.py) 코드를 함께 보관했습니다. 기존 GBIS Excel 노선·정류소·경유 순번 원본은 [프로젝트 교통자료](../../../transit/README.md)에 있습니다.
