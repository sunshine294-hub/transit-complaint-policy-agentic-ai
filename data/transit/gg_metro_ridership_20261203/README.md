# 경기도 광역버스 정류장별 시간대별 승하차 인원 수집 (2026-12-03)

- API: 경기데이터드림 `TBGGMETROPLBUSTKALGHTPSN` (명세: `data/경기도 광역버스 버스노선별 정류장별 시간대별 일자별 승하차 인원_오픈API명세서.xlsx`), 키 `.env GG_DATA_DREAM_API_KEY`.
- 확인한 사실: 전체 58,027,670행, 운행일자 내림차순, 최신 2025-12-31. 명세에 요청인자가 없고 ROUTE_NO·OPRT_YMD·STATION_ID를 넣어도 무시된다. 하루 약 140페이지(1000행/페이지), 페이지당 20~40초, 7개 동시 요청 시 HTML 오류가 난다.
- 그래서 대상 주간 2025-12-15(월)~21(일)만: 시작 페이지를 이진탐색(1594)하고 3개 동시로 받아 만세구 정류장 또는 만세구 광역노선 행만 `raw/page-NNNNN.json`에 남긴다. 중단 후 다시 실행하면 이어받는다. 진행은 `progress.json`(completedAt이 생기면 완료).
- 실행: `run-collect.ps1` (보이는 PowerShell 창) 또는 `node data/transit/gg_metro_ridership_20261203/collect.cjs 20251215 20251221 3`
- 수집 후: `node vulnerability_map/build_stop_seat_ridership.cjs` → `vulnerability_map/output/stop_seat_ridership.json` (기관 지도 「좌석·승하차」 레이어, `stop-demand-map.js`). 수집 도중에 돌려도 받은 날짜까지만 반영되고 패널에 "수집 중"이 표시된다.

잔여좌석 레이어는 `TBGGBUSSEATHISTM`과 같은 데이터셋의 2026-01~10 파일본(`data/followup/service/manse_seat_history_20261125`)을 쓴다. API(9,560만 행, ROUTE_ID 필터 작동)의 최신일도 2026-10-31로 같아서 다시 받지 않았다.
