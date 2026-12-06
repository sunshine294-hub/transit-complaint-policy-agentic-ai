# H404 생활권 목적지 자료

## 지도 생활시설 보강 (2026-11-28)

`manse_osm_living_facilities_20261123.json`은 보유한 Geofabrik 한국 원본 `../osm/south-korea-261123.osm.pbf`에서 이름이 있는 학교·도서관·공공행정·문화/커뮤니티·복지·체육시설을 추출한 공개 지도 자료입니다. `python data/destinations/build_osm_living_facilities.py`를 저장소 루트에서 실행해 재생성하고, `python vulnerability_map/build_facilities.py`로 지도에 반영합니다. 2026-10-01 만세구 경계 내부만 표시합니다.

공식 인허가 전수목록이 아니므로 미수록을 시설 부재로 해석하지 않습니다. 시설마다 OSM 객체 원문 링크를 연결하며, 지점 또는 시설 형상 내부 대표점으로 표시합니다. 실제 출입구와 현재 운영 여부는 검증되지 않았습니다. 접근 정류장과 노선은 기존과 동일한 직선 500m 주변 승차 가능 등록 정류장 기준이며 실제 보행망 통행을 보장하지 않습니다. © OpenStreetMap contributors, [ODbL 이용 조건](https://www.openstreetmap.org/copyright).

대학 소속은 심평원 공식 종별과 다른 속성입니다. [한림대학교의료원](https://www.hallym.or.kr/index.jsp)과 [한림대학교동탄성심병원](https://dongtan.hallym.or.kr/)의 공식 안내를 2026-11-28 확인하고, 심평원 보유 원본의 같은 기관 좌표(경도 127.0799502, 위도 37.2165141)를 연결했습니다. 이 병원은 화성동탄구에 있으므로 **만세구 밖 참고 목적지**로 표시하며 구내 시설 수와 취약지 판정에 포함하지 않습니다. 화면의 병의원 271곳은 구내 270곳과 이 구외 참고 1곳의 합계입니다. 다른 병원은 이름만으로 대학 소속에 배정하지 않습니다.

2026-11-28 세부분류 검증 결과: 생활시설 138개 기록의 ID와 좌표를 보존하고 원본 PBF에서 138개 객체의 분류 태그를 모두 복원했습니다. 학교는 초등학교 31·중학교 11·고등학교 7·대학교 1·학교급 미확인 1곳입니다. `school` 태그와 달리 이름이 ‘운동장’인 1곳은 체육시설, ‘창문아트센터’ 1곳은 시설명 기준 문화·예술센터로 구분합니다. 이름·태그에 근거한 화면 분류이며 법정 학교·시설 등록이나 현재 운영 여부를 확인한 것이 아닙니다.

행정기관은 행정복지센터 10·시청 1곳입니다. 기존 `townhall` 태그에 섞였던 마을회관은 행정기관에서 분리했습니다. 문화·주민공동시설 55곳은 마을회관 51·주민공동/편의시설 2·문화/예술센터(시설명 기준) 1·회관 세부용도 미확인 1곳입니다. 체육 10곳은 종합경기시설·실내체육관·경기장·테니스장·사격장·야구장·학교 운동장·체육센터로 나눴으며 개별 종목을 모르면 미확인으로 표시합니다. 도서관은 일반 3·작은도서관 2곳입니다.

복지·돌봄 원본 6곳은 노인 거주/요양 돌봄 3·경로당 1·요양병원 명칭과 원본 복지 태그가 상충하는 2곳입니다. 마지막 2곳을 법정 복지시설로 확정하지 않고 ‘요양병원(분류 확인 필요)’로 표시합니다. 문화·예술센터도 목록에는 간단한 이름을 쓰며 시설명 기준 분류와 원본 학교 태그의 차이는 시설 상세의 ‘시설 세부분류 근거’에 표시합니다. 원자료에서 확인되지 않는 장애인·아동 시설을 추가하거나 미확인을 0개 시설 부재로 해석하지 않습니다.

OSM 기준일은 2026-11-23이며 최신 운영 상태를 뜻하지 않습니다. 138개 기록 모두 2026-10-01 만세구 경계 내부이고, 병의원·시장과 합친 413개 표시 기록의 ID가 고유하며 좌표가 유한함을 확인했습니다. 서로 다른 출처에 같은 기관이 수록됐을 가능성은 남아 있으므로 기관 전수/고유시설 총계가 아닙니다. 경계 밖은 위 대학병원 1곳뿐입니다. 원본 PBF SHA-256과 `sourceTags`, `sourceCategory`, `subtype`, `classificationBasis`를 JSON에 보관합니다. 기존 ID·좌표를 유지하며 태그만 다시 확보하려면 `python data/destinations/enrich_facility_tags.py`를 실행합니다. `python -m unittest discover -s data/destinations -p test_facility_types.py`, `node vulnerability_map/facilities-ui.test.cjs`, `node vulnerability_map/facility-transit-model.test.cjs`에서 분류 반례, 학교급/시설 세부필터, 오래된 경로 지우기와 기존 주변노선 동작을 검증했습니다.

## 산업단지 통근 목적지 보강

- [바이오밸리 입주기업 위치도 PDF](bio_valley_tenant_location_map.pdf)는 단지 관리기관의 원본 1쪽입니다. 입주기업 필지와 도로, 업종 범례가 포함되어 있어 조사 대상 사업장과 접근 경로를 고르는 데 쓸 수 있습니다. PDF에 작성 기준일, 실제 출입구 좌표, 교대 시각은 표시되지 않습니다. [산업단지관리사업소 원본](https://hsidc.hu.or.kr/down/04_%EC%9E%85%EC%A3%BC%EA%B8%B0%EC%97%85_%EC%9C%84%EC%B9%98%EB%8F%84%28%EA%B2%BD%EA%B8%B0%ED%99%94%EC%84%B1%EB%B0%94%EC%9D%B4%EC%98%A4%EB%B0%B8%EB%A6%AC%29.pdf)
- [읍면동별 제조업체·종사자 CSV](manse_gu_manufacturing_locations_and_workers_2024.csv)는 [화성시 표 원문](hwaseong_manufacturing_2024.source.html)의 만세구 10개 읍면동을 추출한 자료입니다. 2024년 제조업체 15,038개와 종사자 149,100명으로 원문 합계와 일치합니다. 읍면동의 일자리 분포를 보여주며 산단별 고용·교대시간·실제 통행량은 포함하지 않습니다. [화성특례시 기업체현황](https://www.hscity.go.kr/www/partInfo/entrprsSport/entrprsSttus/crprtSttst2.jsp)

## 생활시설과 환승시설

공개 원본과 안내 페이지를 2026-11-24에 확보했습니다. 운영시간은 시설 안에서도 이용 공간에 따라 달라집니다. 운영시간이 게시된 공간을 왕복 시나리오의 목적지로 지정할 수 있습니다.

| 자료 | 범위와 사용 조건 | 공식 출처 |
| --- | --- | --- |
| [화성시 의료기관 현황 CSV](hwaseong_medical_20260515.csv) · [목록 페이지](medical.source.html) | 2026-05-15 기준, CP949, 1,303행·7열. 사업장명, 도로명주소, 의료기관 종류, 전화번호, 진료과목을 포함합니다. 후보를 주소로 추린 뒤 실제 입구와 시간표를 확인해야 합니다. | [공공데이터포털](https://www.data.go.kr/data/15052041/fileData.do) |
| [심평원 2026년 9월 전국 원본 ZIP](hira_15051059.zip) · [화성시 병의원 기본정보](hira_hwaseong_hospitals_202609.csv) · [화성시 병의원 상세정보](hira_hwaseong_hospital_details_202609.csv) | 원본은 공공누리 제1유형으로 제공하는 병원정보서비스·약국정보서비스·의료기관별상세정보서비스의 분기 추출본입니다. 원본 병의원 주소에서 화성시를 골라 1,039행을 저장했습니다. 상세정보에는 진료시간, 점심·접수시간, 휴진 안내가 있으며 값이 비어 있을 수 있습니다. 기본정보와 상세정보의 결합 키는 `암호화요양기호`, 구 필터는 `시군구코드명`의 `화성만세구`입니다. 기관 대표 위치에는 `좌표(X)` 경도와 `좌표(Y)` 위도를 사용합니다. 추출 CSV는 UTF-8 BOM입니다. | [건강보험심사평가원 전국 병의원 및 약국 현황](https://www.data.go.kr/data/15051059/fileData.do) · [공식 ZIP](https://www.data.go.kr/cmm/cmm/fileDownload.do?atchFileId=FILE_000000007735984&fileDetailSn=1) |
| [화성시 전통시장 표준 조회 CSV](hwaseong_markets_standard_grid.csv) · [조회 원본 HTML](hwaseong_markets_standard_grid.source.html) · [화성시 설명](namyang_market.source.html) · [전국 표준데이터 목록](market.source.html) | 표준데이터 도로명주소에 `화성시`를 검색한 5행·16열이며 모두 만세구입니다. 기준일은 2026-11-09입니다. 소재지와 대표 위경도, 장날을 제공합니다. 남양시장은 경도 126.8161034, 위도 37.20900939, 장날이 매월 날짜 끝자리가 1·6인 날입니다. 시장 입구와 당일 판매 시간은 별도로 확인해야 합니다. CSV 인코딩은 UTF-8 BOM입니다. | [전국전통시장표준데이터](https://www.data.go.kr/data/15012894/standard.do) · [화성시 전통시장 안내](https://www.hscity.go.kr/www/partInfo/taxEcnmy/lvlhEcnmy/trditMarket.jsp) |
| [남양도서관 이용시간](namyang_library_hours.source.html) · [오시는 길](namyang_library_map.source.html) | 남양읍 역골중앙로 143. 종합자료실은 평일 09:00~22:00, 토·일 09:00~18:00입니다. 매월 둘째·넷째 월요일과 법정공휴일의 휴관 조건이 게시되어 있습니다. 입구 좌표와 접근 경로는 현장 확인이 필요합니다. | [도서관 이용 안내](https://www.hscitylib.or.kr/nylib/contents/40030/contents.do) · [오시는 길](https://www.hscitylib.or.kr/nylib/contents/40033/contents.do) |
| [모두누림센터 운영 안내](modunurim_hours.source.html) · [찾아오시는 길](modunurim_map.source.html) · [누림청소년문화의집 시간](nurim_youth_hours.source.html) | 남양읍 시청로 155. 스포츠센터 안내와 2층 청소년문화의집 운영시간은 따로 적용합니다. 청소년문화의집은 화~금 09:00~21:00, 토·일 09:00~18:00이며 토·일 점심시간 12:00~13:00과 월요일·법정공휴일 휴관을 안내합니다. | [모두누림센터](https://www.hswf.or.kr/modunurim/61) · [화성시 청소년문화의집 안내](https://www.hscity.go.kr/www/partInfo/femaleFamily/Welfare4/Welfare4_2.jsp) |
| [화성시 보건기관 안내](hwaseong_public_clinics.source.html) · [남양노인보건센터 안내](namyang_senior_public_health.source.html) | 남양시장로 25-2 등 보건기관 후보 주소를 확인할 수 있습니다. 보건지소와 노인보건센터의 서비스, 이용 자격, 진료시간을 구분해 적용해야 합니다. | [화성특례시 보건소](https://www.hscity.go.kr/health/index.do) · [노인보건센터 이용 안내](https://www.hscity.go.kr/health/business/dementia/dementia05.jsp) |
| [화성바이오밸리 사업개요](bio_valley.source.html) · [업종별 배치계획도](bio_valley_industrial_layout.jpg) | 마도면 청원리 1249번지 일원에 있는 산업단지의 공식 개요, 배치계획과 토지이용을 확인할 수 있습니다. GBIS 바이오단지종점 정류장 ID는 `233000297`이며 경도 126.7652333, 위도 37.17245입니다. 업체별 교대 시각과 근로자가 이용하는 출입구는 확인되지 않았습니다. | [산업단지관리사업소](https://hsidc.hu.or.kr/lmth/02_industry/industry01_09.asp) · [캡스톤 GBIS 원본](../capstone/README.md) |
| [수원역환승센터 안내](suwon_transfer_center.source.html) · [2017년 개통 당시 2층 배치도](suwon_transfer_center_2f.pdf) | PDF의 버스 노선표는 개통 당시 자료입니다. H404 승차 위치의 기준은 GBIS 정류장 ID `201000592`인 수원역환승센터(6승강장)입니다. 캡스톤 GBIS 좌표는 경도 126.9984667, 위도 37.2654입니다. 층간 보행 연결과 승차 위치는 현장 대조가 필요합니다. | [수원도시공사 이용 안내](https://www.suwonudc.co.kr/park/PageLink.do?link=forward%3A%2FPageContent.do&menuNo=080000&subMenuNo=080100&thirdMenuNo=080101) · [화성도시공사 노선 안내](https://www.hu.or.kr/www/M040000/M040800/M0408002/M04080021.jsp) · [캡스톤 GBIS 원본](../capstone/README.md) |

심평원 화성시 기본정보 1,039행 가운데 `화성만세구`로 기재된 기관은 270곳입니다. 상세정보는 화성시 234곳과 만세구 61곳에 연결됩니다. 만세구에서 진료 시작·종료 항목이 모두 채워진 기관은 토요일 53곳, 일요일 11곳입니다. 빈 항목의 실제 운영 여부는 시설별로 확인해야 합니다.

병원·시장은 주소 또는 시설 대표 좌표로 결합할 수 있습니다. 정류장과 승강장은 GBIS `stationId`를 사용합니다. 출입구의 정확한 도보 좌표, 시설별 필요 체류시간, 실제 교대 시각, 현장 환승 동선은 추가 확인 항목입니다.
