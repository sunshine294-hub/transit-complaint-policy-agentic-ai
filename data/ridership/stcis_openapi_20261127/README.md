# STCIS Open API 만세구 수집 결과

2026-11-27 발급 키로 실제 조회했습니다. 키는 프로젝트 루트 .env의 STCIS_API_KEY에 저장했으며, .env는 Git 제외 상태이고 추적 파일도 아님을 확인했습니다. 원본·CSV·조회기록에는 키를 넣지 않았습니다.

## 확보한 자료

- 만세구(41591) 지역코드 원본 129행: 읍면동 단계 코드 10개와 하위 리 코드가 함께 들어 있습니다. API는 리 코드에서도 읍면동 이름을 반환하므로 이름만으로 합치지 않습니다.
- 버스정류장 1,451행: 정류장 ID 1,451개로 중복 없습니다. STCIS 정류장 ID, 시설관리관청 BIMS ID, ARS, 지역코드를 보관했습니다. 좌표와 승하차 수는 이 응답에 없습니다.
- 2026-11-15 새솔동→새솔동 15분 단위 OD 47행, 반환된 useStf 합계 119통행을 확보했습니다. 119는 이 구간에서 반환된 행의 합계이며 만세구 전체 통행량이 아닙니다.

## 파일

- manse_internal_od_15min.csv: 실제 받은 만세구 내부 OD 행만 있습니다.
- manse_bus_stations.csv: 공식 정류장 응답 1,451행입니다.
- manse_town_codes.csv: 00으로 끝나는 읍면동 단계 코드 10개입니다.
- raw/: 실제 응답 바이트입니다. areas_manse.json, stations_manse.json, od_*.json 및 진단용 probe_*.json이 있습니다. 서울 공식 예제는 진단용으로만 보관했으며 만세구 CSV에 넣지 않았습니다.
- requests.jsonl: 키를 제외한 파라미터·조회 시각·상태·원본 SHA-256입니다. 네트워크 오류는 오류 종류만 기록했습니다.
- od_query_coverage.csv: 계획한 200조건의 실제 상태입니다. OK 1, NOT_FOUND 22, TRANSPORT_ERROR 11, NOT_ATTEMPTED 166입니다. 시도 중 중단되어 응답도 오류 기록도 남지 않은 요청은 NOT_ATTEMPTED로 표시될 수 있습니다.
- summary.json: 확보 행수와 범위를 기록했습니다.

## 확인한 범위와 한계

11월 15일·24일, 읍면동 단계 10개 코드의 100쌍씩을 계획했습니다. 연결 시간 초과가 반복되어 일괄 조회를 중단했으므로 완료 자료가 아닙니다. 10개 코드 조합만으로는 하위 법정리 간 OD를 포괄하지 않습니다. 정류장 응답에는 116종의 지역코드가 있습니다. 전체 법정리 OD 또는 외부지역을 오가는 OD는 확보하지 못했습니다.

향남읍→남양읍 표본은 현재 코드에서 2026-11-24·20·15·10-24 모두 NOT_FOUND였습니다. 이전 화성시 코드와 과거 날짜의 추가 표본도 결과 없음이었습니다. 이는 해당 조회 결과이며 지역 전체 데이터 부재를 뜻하지 않습니다. 서울 공식 예제(2021-06-30)는 OK 1행으로 반환되었습니다.

NOT_FOUND, 시간대 누락, 네트워크 오류를 0통행으로 바꾸지 않습니다. useStf 단위는 통행, useTm 단위는 초입니다. 시간 필드는 API 원문 tzon, quater(철자 그대로)입니다. 정류장쌍·노선별 OD, 개인 원천 교통카드 내역은 아닙니다. API 응답 건수와 실제 행수, 반환 날짜·출발/도착 코드 및 15분 단위 키 중복을 확인했습니다.

## 재실행

프로젝트 루트에서 Python 표준 라이브러리만으로 실행합니다. 기존 OK/NOT_FOUND 원본을 재사용합니다. 연결 오류 시 전체 수집이 오래 걸릴 수 있으며 명령 종료 후에는 출력 파일과 coverage가 갱신됐는지 확인해야 합니다.

python data/ridership/stcis_openapi_20261127/collect_stcis.py --collect --dates 20261115 20261124

단순 접속·표본·정류장 조회:
python data/ridership/stcis_openapi_20261127/collect_stcis.py

이 명령의 기본 수집 대상은 10개 읍면동 단계 코드이며 만세구 전체 법정리 OD 수집기가 아닙니다. 향후 확장할 때에는 키당 일 10,000회 제한에 맞추어 날짜·출발/도착 범위를 지정해야 합니다.

## 공식 근거

- API 명세: https://stcis.go.kr/pdfjs/web/open_api_guide_v1.2.pdf
- API 목록: https://stcis.go.kr/wps/openapi/devsvc/openApiDevList.do
- 만세구 공식 관할구역: https://www.hscity.go.kr/manse/intro/msItOfficeGdcc.jsp
