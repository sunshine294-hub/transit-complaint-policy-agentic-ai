# 만세구 정류장쌍 통행량 확보 현황

2026-11-25에 한국데이터산업진흥원 데이터안심구역에서 두 데이터셋의 공식 카탈로그 응답을 내려받았습니다. 실제 만세구·H404 통행량은 이용 승인과 집계 결과의 반출 심사가 필요한 상태입니다. 카탈로그의 수정일은 두 건 모두 2026-11-14이며, 설명에 명시된 수록 범위는 2023년 이후입니다. 실제 제공 가능한 최신 운행일은 카탈로그에 표시되지 않습니다. [데이터 검색](https://dsz.kdata.or.kr/svc/data/search.do) · [국토교통부 개방 안내](https://gits.gg.go.kr/web/newboard/3386.do?idx=196662793&mode=view)

- [수도권 교통카드 이용내역 카탈로그 JSON](dsz_kts_001_metropolitan_card_catalog_20261125.json)은 `KTS_001`의 필드 정의 19개와 마스킹 미리보기 10행을 담고 있습니다. 승차·하차 정류장 ID `TCBO_GIN_STTN_ID`·`TCBO_GFF_STTN_ID`, 승하차 일시 `GIN_DT`·`GFF_DT`, 운행일 `OPRAT_DATE`, 정산사와 노선 ID `TCBO_ID`·`TCBO_ROUTE_ID`, 이용자수 `USER_CNT`가 함께 있습니다. SHA-256 `74d36f424dd85093581332dbe59e00390ef881d78fd445e53922555bd304cd53`. [공식 카탈로그 응답](https://dsz.kdata.or.kr/member/apply/add/data_detail.do?dataId=KTS_001)
- [노선정류장 정보 카탈로그 JSON](dsz_kts_007_route_stop_catalog_20261125.json)은 `KTS_007`의 필드 정의 14개와 미리보기 10행을 담고 있습니다. 운행일, 정산사, 노선 ID·번호, 정류장 순번·ID·ARS 번호·좌표가 있어 두 자료의 정류장 ID를 대조할 수 있습니다. SHA-256 `092bfafd95f9f1ceba3df9ecdf08559f37e282fa81797bef0ea545babfaaf04e`. [공식 카탈로그 응답](https://dsz.kdata.or.kr/member/apply/add/data_detail.do?dataId=KTS_007)

공개 STCIS 일반버스·도시철도 OD 화면에서 정류장 선택 요소는 비활성 상태였고, 출발지·도착지 항목의 선택 단위는 행정구역으로 표시됐습니다. 일별 공개 API의 요청 및 응답도 시군구 코드 수준입니다. 경기 교통DB의 정류소간 버스 이용객수는 화면 안내상 경기도 31개 시·군 간 집계입니다. [STCIS 공개 조회](https://www.stcis.go.kr/pivotIndi/wpsPivotIndicator.do?indiClss=IC04&siteGb=P) · [공개 API 명세](https://www.data.go.kr/data/15142069/openapi.do) · [경기 교통DB](https://gits.gg.go.kr/gtdb/web/trafficDb/publicTransport/busOD.do)

## 데이터안심구역 신청서 초안

**분석 목적** — 화성특례시 만세구 대중교통 취약지역 분석입니다. 평일과 토요일에 H404 이용자가 주로 이동하는 정류장쌍을 확인하고, 시간대별 공급과 비교해 배차 개선안을 검토합니다.

**대상 자료 및 기간** — 수도권 교통카드 이용내역(`KTS_001`)과 노선정류장 정보(`KTS_007`)를 함께 신청합니다. GBIS 운행이력과 날짜를 맞출 수 있는 **2026-11-08~24**의 수록 여부를 우선 확인해 주십시오. 2026년 최신 가용 완결 월과 기존 H404 위치 관측일인 2026-10-16·17·24의 수록 여부도 함께 확인해 주십시오. H404 전 구간을 우선 분석하며 만세구 밖의 수원역환승센터를 포함합니다. 후속 분석 범위는 승차 또는 하차 정류장 중 하나 이상이 만세구에 속한 노선으로 요청합니다. H404 식별에는 STCIS `41111014`, GBIS `233000378`을 조회용 참고 키로 제시하고, 정산사 노선 키는 해당 기간의 노선정류장 자료에서 별도로 대조합니다. [H404 GBIS 관측 범위](../followup/service/new_public_20261125/README.md) · [환승 전후 노선쌍 집계 신청 문구](../followup/card/README.md#환승-자료-신청-문구)

**집계 및 반출 요청** — `운행일 × 승차 시간대 × 노선 × 방향 × 승차 정류장 × 하차 정류장`별 유효 통행 건수와 이용자수 집계만 반출하고자 합니다. 정산사별 정류장 및 노선 ID의 대응, `USER_CNT` 정의, 중복 처리 기준, 하차 미태그·추정 하차 구분 가능 여부, 소수 건 셀 처리 기준을 함께 확인해 주십시오. 방향을 유일하게 판별할 수 없는 값은 미상으로 두고, 하차 결측 및 반출 제한 셀은 별도 상태로 집계하겠습니다.

카탈로그와 이용 안내에 직접 연결되는 경로를 확인했습니다. 실제 이용신청은 회원 계정으로 진행되며, 이 기록에는 접수 내역이 없습니다. [이용신청 안내](https://dsz.kdata.or.kr/svc/page/apply/add/index.do) · [안심구역 이용신청](https://dsz.kdata.or.kr/member/apply/add/data_index.do)

## 2026년 11월 26일 이후 개별 승하차 검증

공식 카탈로그의 실제 재수집과 공개 대안 ZIP 확인, 기록 판정 코드·빈 표본 양식은 [H404 개별 승하차 자료 확인 결과](../followup/card/individual_boarding_20261126/README.md)에 있습니다. KTS_001·007의 공개 필드는 재검증했지만 대상일 H404 원자료와 이용 승인은 미확보입니다. 신청 문안 작성과 접수 완료를 구분합니다.

## 2026년 11월 27일 공개 OD 범위 정정

STCIS Z01712 공개 웹 지표는 읍면동 선택도 지원합니다. 실제 11월 14일 남양읍·마도면→서둔동 OD를 신청 없이 수신했습니다. 이는 일반버스·도시철도 전체 노선의 읍면동 집계이며 H404 전용·정류장쌍·개인별 OD는 아닙니다. 당시 확인한 공개 화면·API 요청의 해상도를 공개 서비스 전체의 한계로 일반화하지 않습니다. [실제 응답·선택키·추출 CSV·검증](../followup/card/no_application_20261127/stcis/README.md)과 [신청 없는 추가 수집 결과](../followup/card/no_application_20261127/README.md)를 참조합니다.
