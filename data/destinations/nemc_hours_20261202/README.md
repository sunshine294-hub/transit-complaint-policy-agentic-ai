# 병·의원 요일별 진료시간 (2026-12-02)

- 원천: 공공데이터포털 「국립중앙의료원_전국 병·의원 찾기 서비스」 `getHsptlMdcncListInfoInqire`(Q0=경기도, Q1=화성시). 키는 `.env`의 DATA_GO_KR_SERVICE_KEY이며 저장하지 않습니다.
- [nemc_hwaseong_hours.json](nemc_hwaseong_hours.json): 1,052곳(평일 진료시간 있음 1,048, 일요일 119). [수집 기록·해시](collect_log.json) ← [collect.cjs](collect.cjs)
- [facility_hours.json](facility_hours.json) ← [match_facilities.cjs](match_facilities.cjs): 지도 의료기관 271곳(HIRA 2026-09) 중 **263곳 연결**(이름 일치 + 150m 이내 248곳, 이름·도로명주소 일치이나 좌표만 먼 15곳). 미연결 8곳(이름 불일치·주소 불일치)은 진료시간 미확인으로 둡니다.
- 쓰는 곳: `dashboard/service/build-accessibility.cjs`의 범주 `hospital_open`(진료 중 의료기관, 도착 시각 기준). 출발 시각 + 이동 분이 그 요일의 [시작, 종료) 안이면 셉니다. 점심시간·접수 마감·임시 휴진·공휴일 특례는 반영하지 않습니다.

| 시나리오 | 30분 안 의료기관(전체) 인구 비율 | 30분 안 진료 중 의료기관 인구 비율 |
|---|---|---|
| 평일 08:00 | 88.4% | 53.9% |
| 평일 14:00 | 87.0% | 87.0% |
| 일요일 14:00 | 86.3% | 63.0% |
| 평일 14:00 · 보행 0.8m/s | 74.1% | 74.1% |

검증: `node --no-warnings dashboard/service/test-accessibility-sensitivity.cjs`(진료시간 판정 포함 10개), `verify-accessibility.cjs` 통과.
재실행: `node data/destinations/nemc_hours_20261202/collect.cjs` → `node data/destinations/nemc_hours_20261202/match_facilities.cjs` → `node dashboard/service/build-accessibility.cjs --shards 6`
