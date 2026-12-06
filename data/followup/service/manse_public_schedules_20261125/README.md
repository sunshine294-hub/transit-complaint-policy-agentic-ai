# 만세구 경유 노선 화성도시공사 게시 배차표

2026-11-25 화성도시공사 공개 게시판의 시내 94개 게시물과 마을 39개 게시물을 조회했습니다. 기존 GBIS 만세구 경유 노선 목록의 H 계열 노선명을 게시 제목과 대조했습니다. 번호를 함께 표기한 H120A,B 첨부는 PDF 본문에서 두 노선을 확인했습니다. [시내버스 게시판](https://www.hu.or.kr/user/bbs/BD_selectBbsList.do?q_bbsCode=1041) · [마을버스 게시판](https://www.hu.or.kr/user/bbs/BD_selectBbsList.do?q_bbsCode=1042)

- [첨부 원본 목록](operator_timetable_sources.csv)에 총 96개 파일의 다운로드 URL, 게시일, 제목의 시행일, 파일 경로, 쪽 수와 SHA-256을 기록했습니다. 새 폴더에 80개 PDF를 저장했고, SHA-256이 같은 기존 PDF 16개는 기존 파일을 연결했습니다. 파일 경로는 프로젝트 루트를 기준으로 합니다.
- [노선별 마지막 게시 표](operator_latest_timetable_by_route.csv)에 28개 H 번호의 조회 결과를 기록했습니다. 27개 번호의 배차표를 확보했습니다. H3은 [GBIS 마을버스 현황](https://www.gbis.go.kr/service/busInfo/townBus.action?centerId=4159000000&cmd=townBus)에서 매봉여객으로 확인되며, 이 게시판에서는 편별 시간표가 발견되지 않았습니다.
- 첨부는 기관이 공개한 예정표입니다. 마지막 게시일과 명시 시행일, 당시 기종점 및 요일을 대조한 다음 사용합니다. 날짜가 오래된 첨부의 현재 적용 여부와 중간 정류장별 예정 시각은 별도로 확인해야 합니다.

## H404 2026-11-01 적용분

[운영사 PDF 원본](H404_20261101.source.pdf)에서 바이오밸리와 수원역환승센터 6승강장 출발 44개를 [신규 CSV](h404_published_terminal_departures_20261101.csv)로 옮겼습니다. [8월 기준 표](../../../transit/schedules/h404_published_terminal_departures_20260801.csv)와 동일한 방향·회차 44개를 대조하니 바이오밸리 두 번째 출발만 05:40에서 05:35로 바뀌었습니다. 21:10·22:40 바이오밸리 출발편의 수원역 도착 후 운행종료 표기는 유지됐습니다. [공식 게시글](https://www.hu.or.kr/user/bbs/BD_selectBbs.do?q_bbsCode=1041&q_bbscttSn=20261101144140678)

[수집 코드](collect_operator_schedules.py) · [시내버스 게시 목록 원본](hu_schedule_city.source.html) · [마을버스 게시 목록 원본](hu_schedule_village.source.html)
