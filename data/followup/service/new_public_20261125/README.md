# 경기버스정보 공개 과거 도착 추가 확보

2026-11-25에 [경기버스정보 모바일 H404 화면](https://m.gbis.go.kr/routeBusLocation/233000378)의 과거 도착 응답을 저장했습니다. 수원역환승센터 6승강장 순번 61에서 [과거도착 URL](https://m.gbis.go.kr/api/pastArrival?routeId=233000378&stationId=201000592&staOrder=61&sDay=2026-11-08)을 11월 5~25일에 각각 조회했습니다. 11월 8~24일은 17일 모두 이벤트가 반환됐고 11월 5~7일과 25일은 결과 코드 4가 반환됐습니다. 이 범위는 해당 조회 시각과 정류소에서 관측한 결과입니다. [공식 앱 이용 안내](https://web1.gg.go.kr/contents/contents.do?ciIdx=987266&menuId=1534111)

| 자료 | 범위 | 확보 파일 |
| --- | --- | --- |
| H404 전체 순번 | 11월 8~24일 × 124순번, 총 2,108 조합에서 45,560행. 기존 248개 조합과 신규 1,860개 조합. | [응답 JSONL](gbis_h404_2026-11-08_to_2026-11-24.jsonl) · [이벤트 CSV](gbis_h404_2026-11-08_to_2026-11-24.csv) · [조회 범위](gbis_h404_2026-11-08_to_2026-11-24_coverage.csv) · [검증](gbis_h404_2026-11-08_to_2026-11-24_validation.json) |
| H404 연결편 | 400·400A·H404-1·20-3·20-4 대표 39순번 × 17일, 663개 조합 중 659개에서 14,627행. 기존 80개 조합과 신규 583개 조합. | [응답 JSONL](gbis_connections_2026-11-08_to_2026-11-24.jsonl) · [이벤트 CSV](gbis_connections_2026-11-08_to_2026-11-24.csv) · [조회 범위](gbis_connections_2026-11-08_to_2026-11-24_coverage.csv) · [검증](gbis_connections_2026-11-08_to_2026-11-24_validation.json) |
| 만세구 경유 대표 순번 | 기존 155개 노선 대표 순번 1개씩 × 17일, 2,635개 조합 중 2,427개에서 34,921행. 결과 없음 208개. 기존 479개 조합과 신규 2,156개 조합. | [응답 JSONL](gbis_manse_samples_2026-11-08_to_2026-11-24.jsonl) · [이벤트 CSV](gbis_manse_samples_2026-11-08_to_2026-11-24.csv) · [조회 범위](gbis_manse_samples_2026-11-08_to_2026-11-24_coverage.csv) · [검증](gbis_manse_samples_2026-11-08_to_2026-11-24_validation.json) |
| 조회 가능일 조사 | H404 수원역 6승강장 순번 61의 21개 날짜 요청. | [응답 JSONL](gbis_probe_2026-11-05_to_2026-11-25.jsonl) · [이벤트 CSV](gbis_probe_2026-11-05_to_2026-11-25.csv) · [조회 범위](gbis_probe_2026-11-05_to_2026-11-25_coverage.csv) · [검증](gbis_probe_2026-11-05_to_2026-11-25_validation.json) |

H404와 연결편은 [기존 H404 2일치](../../../transit/schedules/README.md)와 [연결편 출처](../../../extra_transit/README.md), [바이오단지 연결편](../../field/README.md)의 요청 조건에서 확장했습니다. 만세구 대표 순번은 [기존 대상 선정](../README.md)을 그대로 유지합니다. 대표 순번 응답의 `source_format=selected_fields`는 이전 조사에서 보존한 일부 필드로 정리됐음을 뜻합니다. 해당 JSONL 행의 `source_record`에는 이전 수집 레코드를 함께 넣었습니다. `source_archive`는 `data/` 기준 재사용 출처입니다.

조회 범위 표의 `events_returned`는 기록이 확인된 경우, `no_records_returned`는 응답에 기록이 없는 경우, `request_error`는 요청 실패입니다. 빈 응답만으로 미운행이나 결행을 판정할 수 없습니다. 이벤트의 `infotm`은 운행 기준일이고, 자정 이후 실제 날짜·시각은 원 필드에 유지했습니다. 이전 수집에서 보존하지 않은 필드와 원 응답의 빈 도착·출발 시각은 공란입니다. 여러 자료를 결합할 때는 `service_date`, 노선 ID, 정류소 ID, 순번의 조합으로 중복 조회를 식별할 수 있습니다. 만세구 대표 순번과 H404 전체 순번 파일에는 H404 순번 96의 17개 일자 조합이 겹칩니다. 조회 가능일 조사에는 H404 순번 61의 17개 일자 조합이 겹칩니다. 연결편의 결과 없음 4건은 바이오단지종점의 20-3·20-4에서 11월 8일·9일에 반환됐습니다. 네 작업에서 HTTP 및 응답 해석 오류는 0건이었습니다.

[수집 코드](collect_gbis.py)와 [만세구 대표 수집 코드](collect_manse.py)는 중간 기록을 저장하며 동시 요청을 6개로 제한합니다. [검증 코드](validate_gbis.py)는 요청 조합 중복을 검사하고 응답의 운행일·노선·정류소·순번과 CSV 전체 행을 대조합니다. 검증 JSON에 데이터 건수 및 SHA-256이 있습니다.