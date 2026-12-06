# 경기도 광역·좌석형 버스 운행이력

공공데이터포털의 연결 상세 화면에서는 파일이 표시되지 않았습니다. 경기데이터드림의 공식 FILE 탭 목록에서 직접 링크를 확인해 원본 ZIP 두 개를 내려받았습니다. 두 파일의 게시 바이트 수와 수신 바이트 수가 일치합니다. 적용 대상 노선과 날짜는 압축 내부의 키에서 확인했습니다. [공공데이터포털 15178764](https://www.data.go.kr/data/15178764/fileData.do) · [보관한 제공처 파일 목록](gyeonggi_file_index.source.json)

| 원본 | 범위 | 만세구 경유 노선 추출 결과 |
| --- | --- | --- |
| [노선별 자료 ZIP](gyeonggi_seated_bus_route_history_2026.source.zip) · [공식 다운로드](https://data.gg.go.kr/portal/data/file/downloadFileData.do?infId=95606815F8ACB218240439711375&infSeq=2&fileSeq=16952) | 765,835,331바이트. 2026년 1~10월 UTF-8, 세로줄 구분 CSV 10개. 끝까지 읽어 각 멤버 CRC를 검사했습니다. | 12개 노선의 **2,912,845행**. [노선별 범위](manse_seated_route_coverage.csv) · [월별 파일명과 검증](seated_route_history_validation.json) |
| [운행기록표 원본 ZIP](gyeonggi_seated_bus_operation_ledger_2026.source.zip) · [공식 다운로드](https://data.gg.go.kr/portal/data/file/downloadFileData.do?infId=95606815F8ACB218240439711375&infSeq=2&fileSeq=16953) | 1,547,766,352바이트. 2026-01-01~10-31 날짜별 CP949 운행기록표 CSV 111,153개. 전체 ZIP 멤버 CRC 검사 통과. | 같은 12개 노선의 **일자별 운행기록표 3,648개**. [대상 노선 압축본](manse_seated_bus_operation_ledgers_2026.zip) · [멤버 목록](manse_seated_bus_ledger_member_index.csv) · [추출 검증](seated_bus_ledger_validation.json) |

대상 12개 노선은 `1002`, `1008`, `3102`, `5101`, `5609`, `8155`, `8156`, `8471`, `8472`, `9802`, `G1003`, `G8157`입니다. GBIS 노선 ID로 선별했으며 이 노선들의 관외 정류소 기록도 보존했습니다. 11월 파일은 두 ZIP에 없습니다.

노선별 파일의 시각은 원본 열 기준 **카드태그시간**입니다. 24시 이상의 원본 시각과 운행일은 그대로 유지했습니다. 정류소별 도착·출발 예정표나 운영사의 결행 판정과 구분해 사용합니다. 월별 추출본은 `manse_seated_route_history_YYYYMM.csv.gz` 이름으로 저장했습니다.

원본 SHA-256

- 노선별 자료 `4880b31560677951561fefb0db952567911a6af4609dc37d592b63010caf81ac`
- 운행기록표 `6e1e251cda9e11bd004a5a41c0ddba512c713e04b0d2810639716c364e07fec3`

[노선별 파일 추출 코드](extract_route_history.py) · [운행기록표 추출 코드](extract_operation_ledgers.py)
