# 횡단·승차 관련 공개 원본

2026-11-25에 양노리입구·바이오단지종점과 수원역환승센터 조사에 참고할 수 있는 공개 시설 자료와 조사 보고서를 내려받았습니다.

| 파일 | 실제 확인 범위 |
| --- | --- |
| [경기도 횡단보도 원본 CSV](gyeonggi_crosswalks.source.csv) | CP949, 26열·16,980행. 수원시 등록분은 2025-06-30 기준 2,062행이며 공란을 제외한 고유 관리번호는 1,708개입니다. 화성시 등록 행은 없습니다. [경기데이터드림](https://data.gg.go.kr/portal/data/service/selectServicePage.do?infId=8769KAMHJ9Z7ZW3XR4A026952193&infSeq=1) · [공식 CSV 다운로드](https://data.gg.go.kr/portal/data/sheet/downloadSheetData.do?downloadType=C&infId=8769KAMHJ9Z7ZW3XR4A026952193&infSeq=1) |
| [화성시 GIS 원본 ZIP](hwaseong_gis_tables_202308.source.zip) | 2023년 8월 등록 자료의 ZIP 원본입니다. 17개 멤버 CRC 검사 결과 오류가 없었습니다. 교차시설 375행과 정류장 시설대장 995행이 포함됩니다. 해당 CSV는 시설대장의 명칭과 속성을 담고 있으며 좌표 열은 없습니다. [공공데이터포털](https://www.data.go.kr/data/15118266/fileData.do) |
| [화성시 어린이보호구역 원본 CSV](hwaseong_child_protection_zones_20260801.source.csv) | 2026-08-01 기준 194행이며 만세구 66행입니다. 주소와 지정일을 제공합니다. [공공데이터포털](https://www.data.go.kr/data/15119897/fileData.do) |
| [수원역환승센터 배치 자료](suwon_station_transfer_center_site_plan.source.pdf) | 수원 도시관리계획 원본 165쪽입니다. PDF 70쪽(인쇄면 68쪽)에 2층 통합승강장, 내부 횡단 지점, 대기공간 계획 도면이 있습니다. [수원시 원본](https://www.suwon.go.kr/common-upload/upload/board/2022/2/4/dd540519-8892-4317-baf5-7f187ce3ac9d.pdf) |
| [수원역환승센터 모니터링 연구](suwon_station_transfer_center_monitoring_2017.source.pdf) | 수원시정연구원 보고서 원본 180쪽입니다. 4장에 개통 전후 교통카드 환승 분석과, 5장에 이용자 설문·인터뷰 결과가 있습니다. [수원시정연구원](https://www.suwon.re.kr/board/board.php?bo_table=research_reports&wr_id=211) |
| [수원역 동측 환승센터 정책브리프](suwon_station_east_transfer_brief_2021.source.pdf) | 수원시정연구원 2021년 정책브리프 원본 8쪽입니다. 3쪽에 당시 주변 정류장 배치와 교통카드 기반 환승 통행 분석이 있습니다. [수원시정연구원](https://www.suwon.re.kr/board/board.php?bo_table=brief&page=13&wr_id=4) |

[수원시 등록분 CSV](suwon_crosswalks.csv)와 [조사 후보 14곳 대조표](survey_site_crosswalk_coverage.csv)를 만들었습니다. 경기데이터드림 자료에서 수원역 6승강장 반경 200m에는 0행, 반경 500m에는 25행이 있었습니다. 가장 가까운 등록점은 덕영대로의 수원-0126으로 직선거리 249.6m입니다. [500m 대조 상세](survey_sites_crosswalks_within_500m.csv)

화성시 지점은 [기확보한 화성시 횡단보도 도형](../manse_gu_crosswalks_20230210.geojson)에서 확인할 수 있습니다. 위 거리 대조는 시설 좌표와 GBIS 정류장 좌표를 사용했습니다. 환승센터 내부 횡단선, 실제 보행 경로, 횡단 대기시간, 승차 시도 및 결과는 현장 관측이 필요합니다. [현장 기록 양식](../field_observations_template.csv)에는 현재 관측 0건입니다.

[검증 결과와 SHA-256](validation.json) · [시설 대조 재현 코드](build_crosswalk_context.py)

## 양노리 도로점용 기록

국민권익위원회가 공개한 [도로점용 민원 사례집 원본](yangnori_crosswalk_acrc_casebook.source.pdf)을 추가로 받았습니다. 107쪽, 1,798,380바이트이며 SHA-256은 `7848cc47fbffbb5e5a2804241808892279cc94a3d06517952342217fcd908a12`입니다. 사례 16의 PDF 71~72쪽(인쇄면 69~70쪽)에 비봉면 양노리 707-1 일원 공장 진출입로 공사와 관련해 2015년 횡단보도 설치 및 2017년 6월 2일 원상복구가 기록돼 있습니다. 문서에는 횡단보도 좌표·버스정류장 ID·현행 시설 상태가 제시되지 않습니다. [국민권익위원회 공개 원본](https://www.acrc.go.kr/boardDownload.es?bid=1020&list_no=31285&seq=1)
