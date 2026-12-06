# 만세구·H404 교통카드 환승과 정류장쌍 통행 자료

2026-11-25에 경기도교통정보센터 공개 조회에서 **2025년 10월 대표 토요일의 정류장별 교통카드 평균 환승시간** 원본을 확보했습니다. [조회 안내](https://gits.gg.go.kr/gtdb/web/trafficDb/publicTransport/transferTime.do)

| 원본 | 데이터 행 수 | SHA-256 |
| --- | ---: | --- |
| [화성시 일반](gits_2025_transfer_time_hwaseong_general.xlsx) | 933 | `fb5460d2e206725981e0e33af2687d496462f700283f501d56985648d7a9dffc` |
| [화성시 학생](gits_2025_transfer_time_hwaseong_student.xlsx) | 45 | `7a175d2c5c9ae92b5f27d5b4af21b4348741a2ffcf501583eaba8e1afde84d5a` |
| [수원시 일반](gits_2025_transfer_time_suwon_general.xlsx) | 920 | `8220e7e4f133edaa7343446f839e3c72cb829687b46a58c6edf77edc47738afc` |
| [수원시 학생](gits_2025_transfer_time_suwon_student.xlsx) | 84 | `e3ae93e3db0aabd2bb97a31009df9c3b23f6120655e7020407905a1bfb09e6d5` |

공개 엑셀 양식은 `transferTimeLoad.do`에 `year1=2025`, `select1=31`, `sidoFirstList=3124`(화성) 또는 `3101`(수원), `chuser=01`(일반) 또는 `02`(학생), `mode=Excel`과 나머지 양식 필드를 전송합니다. 네 파일의 ZIP 무결성, 연도·도시·이용자 구분·주말 값, 정류장 키 중복 여부를 확인했습니다. 정확한 대표 토요일 날짜는 원본에 표시되지 않습니다. [공개 결과 화면](https://gits.gg.go.kr/gtdb/web/trafficDb/publicTransport/transferTimeLoad.do)

[만세구·H404 추출 CSV](gits_2025_manse_and_h404_stop_transfer_times.csv)는 **326행·321개 정류장**입니다. 만세구 10개 읍면동 내에는 276행·273개 정류장이 있고, H404 경유 정류장에는 78행·76개 정류장이 있습니다. 두 집계에 겹치는 행은 28개입니다. 수원역환승센터 6승강장(`201000592`)의 일반 이용자 평균은 **19.97분**입니다. 이 값은 해당 정류장 교통카드 표본의 평균이며, H404 관련 환승만 특정하거나 정류장 간 보행·대기를 분해할 수 없습니다. 원본에는 환승 건수, 표본 수, 환승 전후 노선, 시간대, 분포가 없습니다.

2025년 정류장 ID를 2026-11-24 GBIS 등록 정보의 `STATION_ID`에 정확히 결합하고 2026-10-01 읍면동 경계로 위치를 판정했습니다. 1,982개 원본 행 가운데 9개는 GBIS 좌표가 연결되지 않아 공간 판정에서 빠졌습니다. 추출 결과에서 원본과 GBIS 정류장명이 다른 11행은 양쪽 이름을 유지했습니다. `h404_stop=1`은 기존 H404 경유 정류장 ID와의 일치를 뜻합니다. 빈 `manse_town_code_2026`은 만세구로 판정된 읍면동이 없는 H404 경유 정류장입니다. UTF-8 BOM CSV이며, `mean_transfer_minutes`는 공개 원값입니다. [GBIS 원본 자료](../../transit/README.md) · [경계](../../geography/README.md) · [H404 정류장 대조 자료](../../ridership/stcis_2025_h404_corridor_stop_daily_average.csv)

프로젝트 루트에서 `python data/followup/card/build_transfer_times.py`로 CSV를 재생성할 수 있습니다. 확인한 버전은 Python 3.13, openpyxl 3.1.5, Shapely 2.1.2입니다. CSV SHA-256은 `52edd6c00edd7f170f898b67dab87d9102f1a0a989923c76e04b78bbebcd9116`입니다.

## 실제 정류장쌍 통행과 환승 노선쌍

정류장쌍 통행량과 환승 전후 노선쌍의 비식별 집계는 확보하지 못했습니다. 공개 STCIS 일반버스·도시철도 OD API와 경기 교통DB OD는 시군구/시군 집계이고, 국토교통부의 경기 최빈교통이용경로 API는 출·도착 행정구역과 순위별 경로를 제공합니다. 정류장 평균 환승시간이나 노선별 환승 승하차에서 서로 연결된 두 노선과 두 정류장을 식별할 수 없습니다. [STCIS OD API](https://www.data.go.kr/data/15142069/openapi.do) · [경기 교통DB OD](https://gits.gg.go.kr/gtdb/web/trafficDb/publicTransport/busOD.do) · [최빈교통이용경로 API](https://www.data.go.kr/data/15154303/openapi.do)

한국교통안전공단의 수도권 교통카드 이용내역 `KTS_001`과 노선정류장 `KTS_007`이 정류장쌍 자료의 확인된 공식 경로입니다. 기존 [OD 신청 초안](../../ridership/manse_gu_stop_od_access_20261125.md)에 아래 환승 항목을 함께 넣을 수 있습니다. 카탈로그에서는 환승건수 `TRS_CNT`, 트랜잭션 ID `TRNSC_ID`, 가상카드번호 `VIRTL_CARDNO`의 존재와 국문 명칭을 확인했습니다. 환승 체인 내 값의 정의, 키의 유일 범위, 정산사 간 연결 여부는 제공기관 확인이 필요합니다. 회원 이용신청과 분석·집계 결과 반출 승인 절차가 있으며, 이번 작업에서 이용신청은 접수하지 않았습니다. [교통카드 카탈로그](https://dsz.kdata.or.kr/member/apply/add/data_detail.do?dataId=KTS_001) · [노선정류장 카탈로그](https://dsz.kdata.or.kr/member/apply/add/data_detail.do?dataId=KTS_007) · [이용신청 안내](https://dsz.kdata.or.kr/svc/page/apply/add/index.do)

### 환승 자료 신청 문구

화성특례시 만세구 대중교통 취약지역 분석을 위해, GBIS 운행기록이 있는 **2026-11-08~24**의 수도권 교통카드 자료와 최신 가용 완결 월의 수록 여부를 확인 부탁드립니다. 만세구 내 정류장에서 이루어진 환승과 H404가 환승 전후 수단 중 하나인 연결을 우선합니다. 수원역환승센터 등 만세구 밖 H404 경유지 및 버스–철도 연결도 포함해 제공 가능한 범위를 알려 주십시오.

반출하고자 하는 결과는 `운행일 또는 요일 유형 × 하차 시간대 × 직전 수단·노선·하차 정류장 × 다음 수단·노선·승차 정류장`별 유효 연결 건수 및 환승 소요 분포 집계입니다. 양쪽 태그 시각이 유효한 표본의 수와 하차 미태그·정류장 미연결 등의 누락 건수를 함께 요청합니다. 가능한 최소 시간 간격, 소수 건 비공개 기준, 자정 전후 운행일 처리, 정산사 간 체인 연결 방법과 제공기관의 환승 정의를 알려 주십시오. 개별 가상카드 식별값이나 개인별 통행기록을 반출할 계획은 없습니다.

## H404 개별 실제 승하차 확인

[2026년 11월 26~27일 실행 결과](individual_boarding_20261126/README.md)는 공식 원문·공개 ZIP·기존 집계자료를 구분하고, 개인 표본을 실제 태그로 인정하기 위한 검증 코드와 빈 양식을 제공합니다. 현재 확인된 H404 개인 연결 표본은 미확보이며, 안심구역 계정 인증·이용승인 또는 동의한 이용자 기록이 남아 있습니다.

## 신청 없는 추가 확보 결과

[2026년 11월 27일 실제 수집과 검증](no_application_20261127/README.md)에 H404 11월 16일 공개 이용량, 읍면동 OD, 경기도 시군 OD, 별도 영천시 카드 이벤트 예제를 추가했습니다. H404 개인 승하차 연결 원자료는 미확보이며, 공개 Z01712의 읍면동 조회 가능 범위는 실제 응답으로 정정했습니다.
