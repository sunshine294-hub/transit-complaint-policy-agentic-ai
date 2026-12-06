# H404 교통카드 추가 표본

교통카드 빅데이터 통합정보시스템(STCIS)의 차내 재차인원 화면에서 H404(`41111014`)의 2026년 10월 23일(금), 24일(토), 25일(일)을 각각 조회했습니다. 10월 24일은 [캡스톤 차량 위치 로그](../capstone/README.md)와 동일한 날짜입니다. 기존 10월 16~18일 표본의 후속 표본으로 사용할 수 있습니다. [STCIS 조회 화면](https://www.stcis.go.kr/pivotIndi/wpsPivotIndicator.do?indiClss=IC03&indiSel=IC0303&siteGb=P) · [기존 카드 자료](../ridership/README.md)

- [정류장·시간대별 재차인원 CSV](stcis_h404_stop_hourly_onboard_2026-10-23_to_25.csv)는 UTF-8 BOM이며 경유 순번 124개 × 시간 24개 × 3일, 총 8,928행입니다. 날짜·정류장 순번·시간 키에 중복이 없으며 원본의 04시~23시, 00시~03시 순서를 보존했습니다.
- [23일](stcis_h404_onboard_2026-10-23.source.html) · [24일](stcis_h404_onboard_2026-10-24.source.html) · [25일](stcis_h404_onboard_2026-10-25.source.html) HTML에는 임시 세션 접미사를 제거한 공식 조회 응답을 보관했습니다. CSV의 SHA-256은 `35b550866ce0ec30ad35cd605404556a558a60a36f65b8a1359e12974179d7a5`입니다.
- 순번은 STCIS 기준 0~123입니다. GBIS 순번과 결합할 때 정류장 이름과 경유 순서를 대조해야 합니다. 시간대 단위 재차 인원은 같은 승객을 여러 정류장에서 셀 수 있습니다. 정류장쌍 통행량, 편별 승하차, 실제 도착·출발에 필요한 항목은 이 표의 제공 범위 밖입니다.

## 추가 자료 조회 결과

- [경기도 일자별 정류소 승하차](https://www.data.go.kr/data/15144886/fileData.do)는 정류소별 최초 승차·환승·하차 합계를 안내합니다. 포털 설명상 2025-06-01은 시트 표본이며 원본은 배포처 파일 탭을 통해 제공합니다. [배포처 페이지](https://data.gg.go.kr/portal/data/service/selectServicePage.do?infId=MZCREO5CKHZM6PJEA55P37391662&infSeq=1)의 응답에서 파일 목록이 로드되지 않아 최신 월 원본은 미확보입니다.
- [GBIS 과거 도착시각](https://web1.gg.go.kr/contents/contents.do?ciIdx=987266&menuId=1534111)은 앱에서 노선·정류소와 최근 날짜를 선택해 보는 기능입니다. [도착정보 API](https://www.data.go.kr/data/15080346/openapi.do)는 인증키가 필요한 실시간 조회입니다. 2026년 H404의 전체 정류장을 포함한 편별 예정 시각 및 실제 일괄 운행 기록의 공개 파일은 확인되지 않았습니다.
- [경기도 좌석형 운행 이력](https://www.data.go.kr/data/15178764/fileData.do)의 상세 연결은 오류 화면이었고, 경기데이터드림의 공식 FILE 탭에서 원본을 별도로 확보했습니다. [만세구 경유 광역·좌석형 12개 노선 자료](../followup/service/manse_seat_history_20261125/README.md)
