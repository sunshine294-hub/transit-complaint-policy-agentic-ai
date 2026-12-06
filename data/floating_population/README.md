# 화성시·경기도 유동인구 자료 확보 현황

확인일 2026-11-25.

| 저장 파일 | 검증 내용 |
| --- | --- |
| [화성시 공개 CSV](hwaseong_floating_sample_15135464.csv) | 경기데이터드림 시트의 공개 다운로드에서 원본을 확보했습니다. CP949, 헤더 31열, 데이터 2,976행 및 빈 줄 1개입니다. 모든 행의 시군구 코드는 기존 화성시 `41590`입니다. 날짜 필드에는 2023-12-01~2024-01-29의 60개 날짜가 있고 시간코드는 0~23입니다. 파일에는 격자 ID·좌표·읍면동 열이 없습니다. 날짜·시간·내외국인 키는 2,420개로 중복이 있으며 각 행은 서로 다른 값을 포함합니다. 만세구에 속한 행을 식별하거나 중복 키의 의미를 확인하기 전까지 지역별·시간대별 합산에 쓰지 않습니다. |
| [화성시 공개 자료 카탈로그](hwaseong_floating_sample_15135464.catalog.json) | 공공데이터포털 JSON 원본 1,868바이트입니다. 카탈로그 ID 15135464를 확인했습니다. 공개 목록은 이동통신 기지국 자료를 50m 셀에 배분한 시간대별 자료 2,976행으로 설명합니다. 목록에 관측 기간과 세부 공간 범위가 없어 만세구 포함 여부와 시점은 CSV 본문으로 확인해야 합니다. [공공데이터포털](https://www.data.go.kr/data/15135464/fileData.do?recommendDataYn=Y) |
| [경기도 행정동 유동인구 카탈로그](gyeonggi_admin_dong_floating_15128449.catalog.json) | 공공데이터포털 JSON 원본 2,252바이트입니다. 카탈로그 ID 15128449를 확인했습니다. 시간대별·성별·연령별·내외국인 집계이며, 제공처 안내에 따르면 시트는 샘플이고 전체 원본은 FILE 탭에 있습니다. [공공데이터포털](https://www.data.go.kr/data/15128449/fileData.do) |
| [경기도 2025년 공동구매 데이터 규격서](gyeonggi_2025_private_data_procurement_schema.xlsx) | 경기도청 첨부 원본 169,122바이트입니다. ZIP 구성과 무결성을 검사하고 워크북을 열었습니다. `목록` 시트 11~14행에 경기도 전역의 2024년 50m 셀 유동인구 관련 품목이 나옵니다. 공동구매 표준안이므로 실제 데이터 제공 여부와 현재 공개 범위는 개별 확인이 필요합니다. [공고 원문](https://www.gg.go.kr/bbs/boardView.do?bIdx=151009023&bcIdx=601&bsIdx=469&menuId=1547&page=1) · [첨부 원본](https://www.gg.go.kr/cmmn/download.do?idx=856654) |
| [경기도 2026년 공동구매 데이터 규격서](gyeonggi_2026_private_data_procurement_schema.xlsx) | 경기도청 첨부 원본 185,994바이트입니다. `전체 목록(78)` 시트에서 경기도 전역 2026년 50m 셀 유동인구 품목은 공개 여부 X, 행정동 유동인구 품목은 O로 표시됩니다. 공개 범위는 참여 시군과 실제 배포 파일에서 확인해야 합니다. [첨부 원본](https://www.gg.go.kr/cmmn/download.do?idx=885405) |

화성시 공개 CSV는 제공처의 브라우저 다운로드를 이용했습니다. 직접 요청에는 보안 정책 또는 접근 안내 HTML이 반환됐습니다. 경기도 행정동 유동인구 6~8월 전체 원본은 FILE 탭에서 확보했으며, 11월 25일 게시 목록의 최신 관측 월은 2026년 8월입니다. [전체 원본과 만세구 읍면동 집계](../followup/population/new_public_20261125/README.md) · [화성시 제공처](https://data.gg.go.kr/portal/data/service/selectServicePage.do?infId=4T4LEVPWDR1FAL7YZJBB36807647&infSeq=1) · [경기도 행정동 제공처](https://data.gg.go.kr/portal/data/service/selectServicePage.do?infId=CQC4H00RD22ALSXD8J8Z34795536&infSeq=1)

최신 셀 단위 유동인구는 경기도 온라인 데이터분석센터에서 이용 승인을 받아 분석할 수 있습니다. 센터는 분석 결과의 반출을 심사하며 원본 반출은 허용하지 않습니다. 신청 시 만세구 및 인접 셀, 해당 연월·요일·시간대, 셀 키·좌표계, 모집단 확대 방식, 소수값 비공개 처리와 500m 집계 결과 반출 가능 여부를 확인합니다. [경기도 이용 안내](https://gnews.gg.go.kr/briefing/brief_gongbo_view.do?BS_CODE=s017&number=70953) · [센터 FAQ](https://data.gg.go.kr/portal/bbs/faq01/searchBulletinPage.do?seq=8)

## 최신 격자 자료 확인과 분석 신청

공개 검색에서 만세구를 식별할 수 있는 최신 격자 유동인구 파일은 확보하지 못했습니다. `data/`의 화성시 분석갤러리 CSV 두 사본은 모두 위 화성시 공개 CSV와 SHA-256이 같습니다. 격자 식별자가 빠진 같은 파일입니다.

- **경기도 온라인 데이터분석센터** 공식 FAQ의 제공 목록에 `유동인구 셀 단위 집계`가 있으며, 격자 통계의 공간 단위로 50m·100m를 안내합니다. 2026년 공동구매 규격서는 50m 셀 유동인구를 비공개로 표시합니다. 실제 적재된 최신 관측 월, 만세구 전체 포함 여부, 요일×시간대가 한 자료에 있는지와 좌표계는 신청 시 확인해야 합니다. 신규 신청에는 분석 목적, 도구, 데이터셋, 보안서약서 및 개인정보처리동의서가 필요합니다. 집계 CSV·지도 등 분석결과는 반출 심사 대상입니다. 경기도 AI데이터행정과 문의 번호는 031-8008-3832입니다. [센터 FAQ](https://data.gg.go.kr/portal/bbs/faq01/searchBulletinPage.do?seq=8) · [경기도 이용 안내](https://gnews.gg.go.kr/briefing/brief_gongbo_view.do?BS_CODE=s017&number=70953) · [경기 데이터 분석센터 이용 정책서 §§3, 7](https://cms.dankook.ac.kr/documents/portlet_file_entry/210668/%EB%B6%99%EC%9E%842.%2B%EA%B2%BD%EA%B8%B0%2B%EB%8D%B0%EC%9D%B4%ED%84%B0%2B%EB%B6%84%EC%84%9D%EC%84%BC%ED%84%B0-%EC%9D%B4%EC%9A%A9%EC%A0%95%EC%B1%85%EC%84%9C%28%EA%B2%8C%EC%8B%9C%EC%9A%A9%29.pdf/4876aa1c-f26f-6b42-3fd8-83d12e71dddf?download=true&status=0)
- **국가데이터처 통계데이터센터(SDC)**가 공개한 민간자료 목록상 SKT의 시간대별(28항목)·요일별(11항목) 유동인구는 2015년 1월부터, 성·연령별(35항목) 유동인구는 현행 항목 기준 2018년 1월부터 모두 2026년 9월까지입니다. 공식 설명서는 성·연령별 자료의 50m 격자, 기준연월, 주중·주말 구분, 소지역코드, UTM-K 좌표 및 통신사 관측치의 인구 환산을 명시합니다. 시간대별 자료의 격자 좌표 및 만세구 포함 여부, 토요일 단독 및 요일×시간 교차 집계 가능 여부는 센터 확인이 필요합니다. 방문 분석 또는 주문형 분석을 신청할 수 있고 결과 반출 심사가 있습니다. 안내전화는 042-381-7220입니다. [SDC 제공자료 목록](https://data.mods.go.kr/sbchome/serviceData/svcOfrDataList.do?curMenuNo=OPT_01_02_01_0) · [국가데이터처 자료 설명서](https://www.mods.go.kr/boardDownload.es?bid=11802&list_no=447883&seq=1) · [SDC 이용절차](https://data.mods.go.kr/sbchome/contents/cntPage.do?cntntsId=CNTS_000000000000960&curMenuNo=OPT_22_01_01_0) · [SDC 주문형분석](https://data.mods.go.kr/sbchome/contents/cntPage.do?cntntsId=CNTS_000000000000105&curMenuNo=OPT_01_05_01_0)
- **매지스 50m 유동인구 상품**의 연계 카탈로그 무료 표기와 판매 페이지의 기본가 200만원 표기가 일치하지 않습니다. 판매 페이지 표본은 2024년 4월이며 만세구 범위와 제공 가능한 최신 관측 월은 확인하지 못했습니다. [공공데이터포털 연계 카탈로그](https://www.data.go.kr/data/94480/linkedData.do) · [빅데이터 유통 플랫폼 상품](https://www.bigdata-covid.kr/product/CD072400250001)
- **LG유플러스 50m 생활인구** 상품은 50m 셀 ID·기준연월·요일·시간대·인구구분을 명시합니다. 공공데이터포털 연계 목록에는 비용 무료, 실제 제공처의 상품 페이지에는 유료로 표시됩니다. 구매 없이 확보한 자료는 2,195바이트의 공식 카탈로그 JSON입니다. 만세구 수록 범위, 격자 경계의 결합 키, 최신 가용 월 및 가격은 확인되지 않았습니다. [보관 카탈로그](lg_uplus_50m_living_population_91149.catalog.json) · [공공데이터포털 연계 목록](https://www.data.go.kr/data/91149/linkedData.do) · [상품 페이지](https://www.bigdata-culture.kr/bigdata/user/data_market/detail.do?id=f513f0b0-b3e9-11ed-aef0-e35816fab8bc)
- **경기기후플랫폼**에는 경기도 50m 유동인구의 주중·주말 주간 평균을 관광자원 방문객 추정에 사용한 사례가 있습니다. 작성 안내의 배포 지표는 관광자원 방문객 추정이며, 기준월·시간대별 50m 원본의 다운로드 경로는 확인되지 않았습니다. [문화서비스 데이터 작성 방법](https://climate.gg.go.kr/ips/data/pdf/데이터_작성방법_생태계서비스_문화서비스.pdf)

### 분석 신청 문안

> 가천대학교 교통 접근성 연구에서 화성특례시 만세구와 인접 H404 버스 운행권의 시간대별 인구 분포를 분석하려고 합니다. 2026년 11월 8~24일의 운행 이력과 같은 기간을 우선 확인하고, 월 단위 원본만 제공된다면 최신 완료 월과 직전 2개월을 요청합니다. 50m 격자 ID 또는 중심 좌표 및 좌표계, 기준일 또는 기준연월, 요일 또는 요일유형, 0~23시 추정 인구, 공간·시간 집계 및 소수값 처리 기준을 함께 확인 부탁드립니다. 평일·토요일·일요일을 구분할 수 있는 요일×시간 교차 집계를 우선 사용하고자 합니다. 센터 내에서 행정경계 및 H404 정류장 위치와 결합한 후, 500m 격자별 월·요일유형·시간대 평균 인구와 미집계 여부를 담은 CSV의 결과 반출 심사를 요청할 계획입니다. 허용되는 최소 공간 및 시간 집계 단위도 안내 부탁드립니다.

이 문안은 신청용 초안입니다. 신청·승인·반출은 진행되지 않았습니다.

## 원본 SHA-256

- `hwaseong_floating_sample_15135464.csv` · `6017ffbb6329213ba784df7a9c48212c1cd2deef3d42d69c7fa9451e86259531`
- `gyeonggi_2026_private_data_procurement_schema.xlsx` · `c10ea5f3a20371a01dd58eb0d4bcc46fd39e4d84541373afcd87291bf39b359a`

- `hwaseong_floating_sample_15135464.catalog.json` · `4966127bb5c0d0c6215bb0b13a5b8bfb3973c04bc67adb7fa67927a84ff04dec`
- `gyeonggi_admin_dong_floating_15128449.catalog.json` · `cea4f40cac5b509cb22ff66c100cd116734043f9443d4b83b6c409f3bda3425a`
- `gyeonggi_2025_private_data_procurement_schema.xlsx` · `9eb3e7d2a51af5c3e845a26c202f02e50593c3f3fa1a15147a5565b1739e28b3`
- `lg_uplus_50m_living_population_91149.catalog.json` · `cd282d962d65ed74ca7862d79473318af64b8ffc5feea98f847ee6dc1afd63e8`
