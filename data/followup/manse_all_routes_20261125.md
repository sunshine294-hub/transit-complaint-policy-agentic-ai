# 만세구 경유 157개 노선 공개 자료

2026년 11월 25일에 만세구 경계와 경기버스정보의 경유 목록을 대조해 노선 ID 157개를 확인했습니다. [노선별 확보 현황 CSV](manse_all_route_data_coverage_20261125.csv)는 각 노선의 경유 순번, 실제 운행이력, 교통카드 집계, 배차표와 광역·좌석형 파일의 포함 여부를 보여줍니다.

| 자료 | 확보 범위 |
| --- | --- |
| [노선·정류소 원본](service/manse_route_registry_20261125/README.md) | 11월 25일 경기버스정보 공개 XLSX 3개, 모바일 노선 상세·경유 목록 314개 응답, 157개 노선의 전체 경유 순번 12,650행. |
| [11월 21·22·24일 구내 운행이력](service/manse_all_routes_20261125/README.md) | 157개 노선의 동일 경유 순번 8,051개를 날짜마다 조회했습니다. 도착·출발 이벤트는 토요일 97,252행, 일요일 91,122행, 화요일 109,366행입니다. 경유 전용 추가 순번 78개는 별도 파일에 있습니다. [11월 8~24일 대표 정류장 기록](service/new_public_20261125/README.md)도 사용할 수 있습니다. |
| [노선별 교통카드 이용량](card/manse_all_routes_20261125/README.md) | 경기 교통DB에서 시내·마을 등 155개 ID를 조회했습니다. 11월 원본 4,141행 중 3,995행을 145개 GBIS ID와 연결했습니다. 134개에는 대표 수요일·토요일 집계가 모두 있습니다. 공항버스 2개 ID는 이 조회 목록의 범위 밖입니다. |
| [공영버스 예정표](service/manse_public_schedules_20261125/README.md) | 27개 H 계열 노선의 공식 게시 첨부 96개를 검증했습니다. 공항버스 8822·8835의 시청 게시 PDF는 [공항버스 자료](service/manse_all_routes_20261125/README.md)에서 찾을 수 있습니다. |
| [1~10월 광역·좌석형 운행 자료](service/manse_seat_history_20261125/README.md) | 원본 ZIP 두 개와 만세구 경유 12개 노선의 정류소·차량별 카드태그 시각 및 잔여좌석 **2,912,845행**, 일자별 운행기록표 **3,648개**를 저장했습니다. |

H404의 비교 기준은 [2026-11-01 시행 예정표](service/manse_public_schedules_20261125/h404_published_terminal_departures_20261101.csv)입니다. 바이오밸리 두 번째 출발은 05:35입니다.

구내 전수 조회 범위는 **11월 21일 토요일·22일 일요일·24일 화요일**입니다. 위 노선별 확보 현황 CSV의 운행 수치는 기존 11월 24일 기준이며, 세 날짜의 수치는 [동일 범위 비교 결과](service/manse_all_routes_20261125/gbis_comparable_service_dates_20261121_22_24.json)에 있습니다. 4주 전역 이력, 회차별 결행 판정, 정류장쌍 OD와 환승 노선쌍은 미확보입니다. [4주 이력 요청안](service/manse_all_routes_20261125/manse_4week_service_history_request_20261125.md)

[월별 실제 운행자료 요청 초안](service/monthly_operations_request_20261125.md)에서 완결월의 일별 운행실적·배차계획과 정류소 이벤트를 받을 수 있는 기관과 요청 항목을 확인할 수 있습니다.

[노선별 확보 현황 재생성 코드](build_manse_route_inventory.py)
