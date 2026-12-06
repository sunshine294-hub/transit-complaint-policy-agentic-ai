# 신청 없는 운영사 공개자료 확인

2026-11-27에 화성도시공사 공개포털·운영사 홈페이지, 화성시 게시 첨부, 공공데이터포털을 실제 GET으로 확인했습니다. **이번 경로에서 새로 확보한 개별 H404 실제 승하차와 실제 수요·OD 행은 모두 0건입니다.** 자료 미확보이며 실제 승객이 0명이라는 뜻은 아닙니다. 안심구역·외부 문의·이용신청·개인 로그인은 진행하지 않았습니다.

## 새로 확보한 근거

- [공식 운영사 노선안내](https://www.hu.or.kr/www/M040000/M040800/M0408002/M04080021.jsp)의 H404 행은 구노선번호 `400-4`, 전환일 `’22.04.01`, 바이오단지회전교차로–수원역환승센터를 표시하며 GBIS 링크에 `routeId=233000378`을 제공합니다. [추출 CSV](h404_official_route_alias.csv)에 보존했습니다. H404-1은 별도 노선이며 `233000444`입니다. 이것은 **구명칭·GBIS 키 대조**이며 정산사 노선키나 모든 과거 400-4 기록의 H404 동일성을 증명하지 않습니다.
- [화성시 2026년 11월 노선정보 게시물](https://www.hscity.go.kr/www/user/bbs/BD_selectBbs.do?q_bbsCode=1162&q_bbscttSn=20261110121934432)의 [공개 XLSX 첨부](https://www.hscity.go.kr/component/file/ND_fileDownload.do?q_fileSn=785529&q_fileId=af981ea8-4aec-4d04-8134-a0df8aec2c19)를 실제 내려받고 ZIP CRC와 내부 셀을 읽었습니다. H404는 sheet1 Excel 200행, 운행업체 화성도시공사, 바이오단지종점–수원역환승센터(6승강장)입니다. 상세 셀은 [evidence.json](evidence.json)에 있습니다. 운행계획 참조자료이므로 승객 수요나 실제 운행 결과로 쓰지 않습니다.
- [새 운영사 공개포털](https://data.hu.or.kr/)의 [공영버스 공개 명세 JSON](https://data.hu.or.kr/api/public/datasets/002)을 보존했습니다. 카탈로그는 76행·20필드·수정일 `2026-08-27 17:10:54`이며 1~12월 이용객 필드가 있습니다. **76행은 메타데이터의 행 수이며 실제 이용객 76행을 받은 것이 아닙니다.** 어느 연도가 수록됐는지·H404의 숫자는 확인하지 못했습니다. 검색에 나타난 2026-11-09는 제부도 관광객 자료의 날짜로 버스 자료의 갱신일이 아닙니다.

## 더 세밀한 승하차 자료인지 확인한 결과

[공공데이터포털의 공영버스 API 명세](https://www.data.go.kr/data/15160014/openapi.do)와 운영사 스키마는 노선×연도×월 이용객 집계입니다. 승객 연결키, 승하차 시각·정류장 쌍, 정류장별·일자별 승하차 필드가 없습니다. 문서화된 `getList` 주소에 인증키 없이 정상 GET 1회한 결과는 HTTP 401, `SERVICE_KEY_IS_NULL`·`returnReasonCode=20`이었습니다. 오류 원문도 해시와 함께 보존했으며 인증을 우회하지 않았습니다. 이 결과는 키 없는 해당 API 접근 거부이며 다른 공개 파일의 존재 여부를 뜻하지 않습니다.

[운영사 이용안내](https://data.hu.or.kr/usage-guide)는 공공데이터포털 활용신청과 serviceKey가 필요하다고 명시합니다. 이번 범위에서는 신청하지 않았습니다. 명세 화면의 예시 JSON은 JavaScript가 `123`, `12.34`, `예시값`을 넣어 생성하므로 실제 관측으로 저장하거나 이용하지 않았습니다.

[사전정보공표](https://www.hu.or.kr/user/bbs/BD_selectBbsList.do?q_bbsCode=1050)의 실제 첫 페이지에는 버스 배차시간표·노선안내·버스공영제 안내 등이 있습니다. 버스 검색 요청은 HTTP 500이었으며 전체 게시물에서 자료가 없다는 결론으로 사용하지 않았습니다. [첨단 운행관리 솔루션 보도자료](https://www.hu.or.kr/user/bbs/BD_selectBbs.do?q_bbsCode=1006&q_bbscttSn=20241230174944149)는 위치 기반 운행준수 관리 설명이며 공개 승객기록 첨부는 확인되지 않았습니다.

기존 `huc_public_bus_ridership_20251231.source.csv`는 월집계임을 알고 있어 반복 다운로드하지 않았습니다. 이번 결과로 신규 H404 수요 수치나 실제 개별 승하차 복원을 주장할 수 없습니다. 확보한 구노선명을 다른 공개 카드자료의 노선 참조와 추가 대조할 수 있으나, 정산사 키와 대상일 경로의 일치가 추가로 확인돼야 합니다.

## 재현과 검증

`collect_operator.py`는 인증 없는 공개 GET만 수행하고 `fetch_manifest.json`에 URL·UTC 시각·HTTP 상태·바이트 수·SHA-256·실패 이유를 기록합니다. `raw/`는 응답 바이트 원문입니다. 수집 실행 순서는 아래와 같습니다. 기존 원장을 지우지 않으며 재실행하면 기록이 추가됩니다.

```powershell
python data/followup/card/no_application_20261127/operator/collect_operator.py
python data/followup/card/no_application_20261127/operator/collect_operator.py stage2_urls.json
python data/followup/card/no_application_20261127/operator/collect_operator.py stage3_urls.json
python data/followup/card/no_application_20261127/operator/collect_operator.py stage4_urls.json
python data/followup/card/no_application_20261127/operator/collect_operator.py stage5_urls.json
python data/followup/card/no_application_20261127/operator/analyze_operator.py
```

`analyze_operator.py`는 저장 원문의 바이트 수·SHA-256, 운영사 별칭과 GBIS 링크, 20개 명세 필드, 예시 생성 코드, XLSX 전체 CRC와 실제 H404 셀, 키 없는 API 오류 응답을 검사합니다. 이 검증 통과는 원문 보존·추출 정확성에 관한 것이며 개별 승하차 자료 확보를 뜻하지 않습니다.
