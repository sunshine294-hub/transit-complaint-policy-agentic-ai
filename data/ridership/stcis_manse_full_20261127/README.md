# 만세구 전체 공개 OD 수집

대상 날짜는 2026-11-14 하루입니다. 만세구 10개 읍면동을 모두 대상으로 전국 목적지로 나가는 방향과 전국 출발지에서 들어오는 방향, 총 20개 읍면동·방향 보고서를 수집합니다. 일반버스·도시철도 전체 노선의 하루 집계이며, 15분·정류장쌍·노선별 또는 개인 원천 교통카드 기록은 아닙니다.

이 폴더에 전체 수집기와 검증기를 두었습니다. 전체 확보 완료 여부는 summary.json의 status 및 complete_direction_groups를 확인하십시오. **20/20 방향의 공개 페이지와 합계가 검증되기 전에는 만세구 전체 확보가 아닙니다.**

## 수집 방법

STCIS 공식 화면의 읍면동 선택기에서 제공하는 산하 법정리 묶음코드를 사용합니다. 기존 단일 상위읍면동코드 00 조회로 전체 지역을 대표하지 않습니다. 행안부 공식 코드표의 만세구 129개 코드와 대조하며, 정류장이 없는 리도 임의로 제외하지 않습니다. 공개 웹 보고서 경로는 API 키가 필요하지 않아 .env나 키를 읽지 않습니다.

이미 받은 정상 원문은 data/followup/validation_20261127/demand/에서 재사용하며 출처·SHA-256을 cache_imports.jsonl에 기록합니다. 원본은 건드리지 않습니다. 새 응답의 세션 접미사는 제거한 뒤 저장하며 원응답과 저장본 해시를 구분합니다. 엑셀 내보내기는 이전 검증에서 요청과 맞지 않는 내용이 반환되어 사용하지 않습니다.

## 파일과 상태

- raw/: 유출·유입 방향별 공개 HTML 응답입니다.
- requests.jsonl, cache_imports.jsonl: 새 요청과 재사용 출처입니다.
- collection_manifest.json: 수집 실행별 페이지 상태와 네트워크 중단 이유입니다.
- manse_all_town_od_20261114.csv: 현재 받은 OD의 고유 행입니다. 내부 OD는 유출·유입 양쪽 응답을 대조하여 중복 없이 저장합니다.
- od_page_completeness.csv: 읍면동·방향 20개 각각의 받은 페이지, 기대 페이지, 원문 총계, 받은 통행 합계, 완료 여부입니다.
- manse_town_coverage.csv: 10개 읍면동의 양방향 수집 상태입니다.
- official_manse_legal_code_groups.csv: 행안부 표에서 복원한 법정리 이름·신구 코드입니다.
- endpoint_totals.csv: 현재 반환된 OD만의 출발지·도착지 합계입니다. 외부지역 전체 통행량이 아닙니다.
- summary.json: 검증 결과와 원본·산출물 해시입니다.
- supervisor_status.json: 자동 재시도를 실행한 경우의 PID, 실행 시각, 최근 결과와 다음 재시도 상태입니다.

완료 판정은 모든 기대 페이지 확보, 응답 날짜·선택지역 일치, OD 키 중복 없음, 페이지 통행량 합계와 원문 총계 일치, 내부 OD 양방향 값 일치를 요구합니다. 자료 미수신·NOT_FOUND·화면 누락을 0통행으로 바꾸지 않습니다. 공개 집계에 표시되지 않은 통행까지 확보했다는 뜻이 아닙니다.

## 실행

프로젝트 루트에서 실행합니다. requests, pandas, beautifulsoup4, openpyxl이 설치된 Python 환경을 사용합니다.

python -B data/ridership/stcis_manse_full_20261127/collect_full.py --offline

위 명령은 네트워크 없이 기존 정상 원문을 가져와 현재 커버리지를 재검증합니다.

python -B data/ridership/stcis_manse_full_20261127/collect_full.py

위 명령은 이미 받은 정상 페이지를 건너뛰고 누락 부분을 이어서 받습니다. 연결 오류가 연속되면 요청을 중단하고 현재 상태를 남깁니다.

python -B data/ridership/stcis_manse_full_20261127/build_full.py

위 명령은 네트워크 없이 원문과 CSV·합계·누락을 다시 검사합니다.

## 공식 출처

- 공개 OD 화면: https://www.stcis.go.kr/pivotIndi/wpsPivotIndicator.do?indiClss=IC04&indiSel=IC0401&siteGb=P
- 공개 보고서: https://www.stcis.go.kr/pivotIndi/indicatorAjax.do
- 행안부 코드 변경: https://www.mois.go.kr/frt/bbs/type001/commonSelectBoardArticle.do?bbsId=BBSMSTR_000000000052&nttId=122595

현재 직접 연결 점검에서는 STCIS 두 도메인의 HTTP·HTTPS가 시간 초과였으며, 화성시 공식 사이트는 같은 환경에서 HTTP 200이었습니다. 원인이 서버 장애인지 접속 제한인지는 확정하지 않았습니다.

## 자동 재시도

python -u -B data/ridership/stcis_manse_full_20261127/supervise_full.py --date 2026-11-14 --hours 2 --interval 300

위 실행기는 최대 2시간 동안 미완료 수집을 시도하며, 각 실행 종료 뒤 300초를 기다립니다. 20개 방향이 검증 완료되면 종료하고, 시간 만료 시 expired로 남깁니다. supervisor.lock으로 중복 실행을 막습니다. 실행 여부와 PID·최근 시각은 supervisor_status.json에서 확인하십시오. 단순 코드 작성이나 실행 요청을 수집 완료로 보지 않습니다.
