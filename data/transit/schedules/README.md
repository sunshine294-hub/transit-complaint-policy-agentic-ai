# H404 및 연결편 시간표 확보 현황

화성도시공사의 2026-11-01 시행 H404 시간표를 추가로 확인했습니다. 8월판과 비교하면 바이오밸리 두 번째 출발이 05:40에서 05:35로 변경됐습니다. 11월 운행 기록 분석에는 [11월 예정표 CSV](../../followup/service/manse_public_schedules_20261125/h404_published_terminal_departures_20261101.csv)를 적용합니다. [공식 첨부와 다른 만세구 경유 노선의 게시 배차표](../../followup/service/manse_public_schedules_20261125/README.md)

| 파일 | 확인된 범위 |
| --- | --- |
| [H404 공식 종점 출발 시각 CSV](h404_published_terminal_departures_20260801.csv) | [운영사 원본 PDF](../H404_화성도시공사_게시시간표_20260801_수정.pdf)에서 바이오밸리와 수원역 6승강장 출발 시각을 각 22개씩 옮겼습니다. 2026-08-01 기준으로 평일·토요일·일요일·공휴일 동일 표기입니다. 바이오밸리 21:10·22:40편의 수원역 도착 후 운행종료 비고도 기록했습니다. `source_table_row`는 PDF 내 번호입니다. 지정 편의 중간 정류소 시각과 실제 운행은 비워 두었습니다. [공식 게시물](https://www.hu.or.kr/user/bbs/BD_selectBbs.do?q_bbsCode=1041&q_bbscttSn=20260929153212755) |
| [KD운송그룹 노선 안내 원문](kd_hwaseong_village_route_guide.source.html) | H404 연결 후보 중 화성여객 20-3·20-4의 양 방향 첫·막차를 제공하는 운영사 웹페이지입니다. 요일 구분이나 편별 출발 시각과 페이지 적용일은 확인되지 않습니다. [운영사 원문](https://www.buspia.co.kr/subpage/bus/in_info.php) |

KD 표에서 20-3 바이오단지종점 출발 첫·막차는 06:50·21:00입니다. 화성시 2026-11-10 마을버스 원본의 해당 방향 값은 06:40·20:50입니다. KD 20-4 표의 종점 표기는 `서강종점`이며 출발 첫·막차는 05:50·20:50입니다. 시청 `사강종점` 출발 방향의 값은 05:40·20:00입니다. 적용일을 확인할 때까지 값을 합치지 않습니다. 400·400A의 수원역 6승강장 통과 예정 시각은 확인되지 않았습니다. [시청 11월 공고](https://www.hscity.go.kr/www/user/bbs/BD_selectBbs.do?q_bbsCode=1162&q_bbscttSn=20261110121919821)

## 국가교통DB GTFS

자료신청 화면의 `교통망 GIS DB → 대중교통 → 대중교통 → 전국 → 2026 → 대중교통GTFS(2025년 기준)`에서 자료 번호 `1887`, 자료 코드 `2026-TM-PT-GTFS-00`을 확인했습니다. 작업공간의 [2026-10-27 배포 ZIP](../../원본_대중교통GTFS/대중교통GTFS(2025년%20기준)_261027.zip)에서 H404의 2025년 3월 평일 1일 기준 [회차별 경유 정류소 시각 CSV](ktdb_h404_trip_stop_times_202503_weekday.csv)를 추출했습니다. ZIP 원본의 SHA-256은 `3fc975a32da73ac3ac111025786562ac2e6c654ad595a58ec7ae4609327444a8`입니다. [신청 화면](https://ktdb.go.kr/www/newAddPbldataReqstData.do?clTy=1&key=202) · [수정판 공지](https://www.ktdb.go.kr/www/selectBbsNttView.do?bbsNo=2&key=45&nttNo=3831)

- `routes.txt`의 H404 노선 ID `BR_TAGO_GGB233000378`에 해당하는 `trips.txt`와 `stop_times.txt`를 `trip_id`로 연결하고 `stops.txt`를 `stop_id`로 결합했습니다. 회차 21개, 고유 정류소 ID 123개, 2,461행입니다. 회차와 정류소 순번 조합은 모두 유일하고 시각은 각 회차 안에서 순행합니다. 양 종점 사이 왕복 19회차와 편도 2회차가 포함됩니다.
- 기준 날짜와 요일은 KTDB 수정판 공지를 따릅니다. ZIP 내부 `calendar.txt`의 `B1`에 주말 값이 1로 표시되지만 KTDB 제공 범위는 평일 1일입니다. 구축 보고서 120쪽에는 정류소 간 구간 속도와 정차시간 가정을 사용해 시각을 추정했다고 명시되어 있어, `timepoint=1`인 행도 추정 여부를 판별할 수 없습니다. 바이오단지종점 마지막 출발도 이 자료에서는 22:25이고, 2026년 운영사 표에서는 22:40입니다. [구축 보고서](https://www.ktdb.go.kr/DATA/pblcte/20260512020132299.pdf)

## 최근 H404 도착 조회

경기버스정보의 모바일 화면에서 H404 노선과 정류소를 선택하면 `과거도착정보`를 조회할 수 있습니다. 조회 화면은 최근 1~7일을 제공하며, 각 정류소·일자별 공개 응답에는 `arrivalDate`, `RArrivalDate`, `depatureDate`, `infotm`, `vehId`, `routeSeq`, `staOrder`가 들어 있습니다. 사이트의 표준 공개 API 문서상 버스 도착 조회는 현재 운행과 도착예정 정보입니다. [경기버스정보 H404 모바일 화면](https://m.gbis.go.kr/routeBusLocation/233000378) · [경기도 앱 이용 안내](https://web1.gg.go.kr/contents/contents.do?ciIdx=987266&menuId=1534111) · [경기버스정보 공개 API](https://www.gbis.go.kr/gbis2014/publicService.action?cmd=openApiInfo)

[2026-11-21·24 H404 정류장별 실측 CSV](gbis_h404_past_arrivals_2026-11-21_and_2026-11-24.csv)와 [조회별 원 응답 JSONL](gbis_h404_past_arrivals_2026-11-21_and_2026-11-24.jsonl)을 저장했습니다. 2026-11-25에 공식 모바일 경유 목록과 기존 정류장 ID·순번 124쌍이 일치함을 확인했습니다. 이 목록의 124개 순번을 각 날짜에 조회해 248건 모두 정상 응답을 받았습니다. CSV의 정류장 식별자, 도착·출발 시각과 제공 필드는 원 응답에서 전 행을 대조했습니다. [공식 경유 목록](https://m.gbis.go.kr/api/routeStations?routeId=233000378) · [수원역 11월 21일 공개 응답](https://m.gbis.go.kr/api/pastArrival?routeId=233000378&stationId=201000592&staOrder=61&sDay=2026-11-21)

| 운행 기준일 | 경유 순번 | 도착·출발 이벤트 행 | 차량·회차 묶음 | 기록이 닿는 범위 |
| --- | ---: | ---: | ---: | --- |
| 2026-11-21 토요일 | 124 | 2,482 | 22 | 순번 1→124 18개, 1→61 2개, 61→124 2개 |
| 2026-11-24 화요일 | 124 | 2,606 | 23 | 순번 1→124 19개, 1→61 2개, 61→124 2개 |

- 운행 묶음은 원 필드 `infotm`(운행 기준일), `routeId`, `vehId`, `routeSeq`의 조합으로 만들 수 있습니다. 45개 묶음에서 같은 `staOrder`의 중복이나 정류장 순번에 따른 시각 역전이 없었습니다. 수원역환승센터 6승강장은 회차점인 순번 61이며 한 묶음에 양방향 구간이 포함될 수 있습니다.
- `arrivalDate`와 `depatureDate`는 제공 필드명을 그대로 썼습니다. 출발·종료 정류장 등에서 비어 있는 도착 42건 및 출발 53건은 공란으로 유지했습니다. 자정이 지난 이벤트는 실제 날짜와 `infotm`를 함께 유지했습니다. 순번 63은 공식 목록에서 경유로 표기되므로 승차 가능한 정류장 분석에는 정차 여부를 별도로 확인합니다.
- [수집 코드](collect_gbis_past_arrivals.py)의 실행 인수는 `2026-11-21 2026-11-24`였습니다. 공개 화면의 조회 보존 기간이 지나면 저장된 JSONL을 원본으로 사용합니다. CSV SHA-256은 `7ce7d16ad117b78f62f2bb758395b536308f0f759f81e0e8ecb274c6a697d295`, JSONL SHA-256은 `bb65c0867be5d42a685aa8bdf227ccb9501f47f3448d45fc1f0d07ce80a4898f`입니다.

위 파일은 2일간 관측된 GBIS 기록입니다. 현행 평일·토요일 편별 중간 정류장 예정 시각은 [기관 요청 초안](h404_stop_times_request_20261125.md)에 정리했습니다.
