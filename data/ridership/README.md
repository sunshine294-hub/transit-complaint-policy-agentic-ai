# H404 생활권 승하차와 통행 수요

확보일은 2026-11-24입니다.

## 확보한 공개 파일

| 파일 | 단위와 검증 |
| --- | --- |
| [전국 정류장별 일평균 원본](stcis_bus_stop_daily_average_2025_source.csv) | 국토교통부 2025년 교통카드 집계 원본입니다. CP949, 179,341행·11열. 출처에서 내려받은 바이트를 보관했으며 SHA-256 `6539c4d648da41ed2c305fbe340df023b449287f3ae1fdf57b975f9f16ccf68f`입니다. [공공데이터포털 목록](https://www.data.go.kr/data/15162142/fileData.do) |
| [화성시·수원시 정류장 추출본](stcis_2025_hwaseong_suwon_bus_stop_daily_average.csv) | UTF-8 BOM, 4,947행. 원본의 2025년 경계 코드 기준 화성시 3,306행, 수원시 4개 구 1,641행입니다. 화성시 전체 코드 `41590`에는 이후 신설된 만세구가 포함됩니다. |
| [H404 경유 구간 결합본](stcis_2025_h404_corridor_stop_daily_average.csv) | UTF-8 BOM, GBIS 노선 `233000378`의 경유 순서 124행. 정류장 번호(ARS, `모바일ID`)·시·정류장 이름으로 114행을 일대일 결합했습니다. 이름 불일치 8행, 해당 시/ARS 값 없음 1행, ARS 없는 경유점 1행은 공란입니다. |
| [H404 정류장·시간대별 재차인원](stcis_h404_stop_hourly_onboard_2026-10-16_to_18.csv) | UTF-8 BOM, 2026-10-16(금)·17(토)·18(일)에 대해 124개 경유 순번×24시간×3일 = 8,928행. 중복 키 없이 원본 시간대의 숫자값을 옮겼습니다. [금요일 조회 원문](stcis_h404_onboard_2026-10-16.source.html) · [토요일 조회 원문](stcis_h404_onboard_2026-10-17.source.html) · [일요일 조회 원문](stcis_h404_onboard_2026-10-18.source.html) |
| [경기 교통DB 2026-10 노선별 승하차](gits_2026-10_h404_400_400a_route_hourly.xlsx) | H404·400·400A 공식 엑셀 원본. 표 머리글 3행 외에 128행입니다. 대표 수요일·토요일의 시간대별 단일·환승·전체 승하차 건수입니다. 표시된 행만 저장됐으며 미표시 시간대는 0으로 보지 않습니다. [경기 교통DB 조회](https://gits.gg.go.kr/gtdb/web/trafficDb/publicTransport/passengersByRoute.do) |

2025년 자료의 이용량은 **정류장의 일평균 승차·하차·환승 건수**입니다. H404 경유 구간 결합본도 정류장 단위로 제공된 전체 이용량이며, 노선·시간대·요일별 숫자를 제공하지 않습니다. `STCIS 정류장ID`와 `GBIS stationId`는 서로 다른 체계입니다. 수원역환승센터 6승강장은 ARS `02985`로 확인했습니다. [원본 직접 다운로드](https://www.data.go.kr/cmm/cmm/fileDownload.do?atchFileId=FILE_000000007645352&fileDetailSn=1)

재차인원 CSV의 단위는 제공 화면에서 쓰는 명입니다. 분석 키는 `service_date`·`stcis_route_id`·`stcis_stop_sequence`·`hour`입니다. 시간은 화면 표기 순서 `04`~`23`, `00`~`03`으로 유지했습니다. STCIS 순번은 0부터 시작하며 수원역환승센터 6승강장은 60입니다. 원문 HTML은 임시 세션 접미사만 제거했습니다. 시간당 표기값의 집계 산식, 차량·운행 회차 ID, 정류장별 승차·하차는 조회 자료에서 확인되지 않았습니다. 재차 합계는 동일 승객을 여러 정류소에서 셀 수 있어 통행량 합계로 해석할 수 없습니다. 하루씩의 실측 집계로 요일 전체를 대표하지 않습니다.

## 기존 자료와 필요한 확인

- [캡스톤 승하차 자료](../capstone/README.md)는 2023-01~2026-09 화성 공영버스 노선 단위 대표 수요일·토요일 시간대별 집계입니다. 신규 10월 자료와 같은 구조입니다. 2026-11 같은 노선의 조회에서는 데이터 행을 반환하지 않았습니다. H404 정류장별·일요일 승하차나 운행 회차별 재차인원 확인에는 별도 자료가 필요합니다. [경기 교통DB 노선별 이용객수](https://gits.gg.go.kr/gtdb/web/trafficDb/publicTransport/passengersByRoute.do)
- STCIS 공개 노선 검색에서 H404는 `41111014`, H404-1은 `41111031`로 확인했습니다. [STCIS 차내 재차인원](https://www.stcis.go.kr/pivotIndi/wpsPivotIndicator.do?indiClss=IC03&indiSel=IC0303&siteGb=P)
- 정밀 OD는 H404 및 연결편의 날짜·요일·시간대×노선·방향×승차·하차 정류장쌍 또는 환승 노선쌍의 비식별 집계가 필요합니다. STCIS 공개 OD 화면의 출·도착 필터는 행정구역입니다. 경기 교통DB의 정류소간 버스 이용객수도 시·군간 집계입니다. 필요한 해상도의 정류장쌍 OD는 교통카드빅데이터시스템 또는 경기도교통정보센터를 통해 제공 여부를 확인해야 합니다. [STCIS 주제별 OD](https://www.stcis.go.kr/pivotIndi/wpsPivotIndicator.do?indiClss=IC04&siteGb=P) · [경기 교통DB OD](https://gits.gg.go.kr/gtdb/web/trafficDb/publicTransport/busOD.do)

## 2026-11-27 Open API 실제 수집

[수집 결과와 조회 범위](stcis_openapi_20261127/README.md)에 만세구 버스정류장 1,451건 및 2026-11-15 새솔동 내부 15분 OD 47행(반환행 합계 119통행)을 저장했습니다. 전체 법정리·대외 OD는 미확보이며, 일괄 조회는 연결 시간 초과로 미완료입니다.

## 만세구 전체 공개 OD 수집 진행

[전체 수집·검증·자동 재시도](stcis_manse_full_20261127/README.md)에 2026-11-14 하루의 만세구 10개 읍면동 양방향 공개 OD 수집기를 추가했습니다. 기존 검증 원문 35페이지·936개 OD를 재사용했습니다. 전체 완료 여부는 해당 폴더 summary.json의 scope_complete와 20개 방향 커버리지로 판단합니다. 현재 STCIS 연결 시간 초과로 전체 수집은 미완료입니다.
