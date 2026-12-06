# H404 방향별 운행 관측

2026년 11월 8~24일의 공개 응답에서 **17일 × 5개 경유 순번 = 85개 응답**을 원본 JSONL과 같은 바이트로 보존했습니다. 원 CSV와 이벤트 1,836행을 대조했습니다. 전체 124순번 기록 기준으로 식별된 출발 방향 구간 738개 중 표본은 737개를 포착했습니다. 앞 9일 393/394, 뒤 8일 344/344입니다. 누락한 관측 구간은 11월 15일 수원역 방면 1개였습니다. [5개 순번 추출 원본](baseline_2026-11-08_to_2026-11-24.jsonl) · [추출·포착률 검증](baseline_validation.json) · [전체 124순번 원본](../../new_public_20261125/README.md)

[수집 대상 CSV](collection_targets.csv)에는 바이오단지종점(1)·양노리입구(28) 수원역 방면과 평동동남아파트(62)·양노리입구(95)·바이오밸리(123) 복편을 담았습니다. 양노리입구는 방향별 정류소 ID가 다릅니다. 수원역 회차점은 순번 61이며, 복편은 그 다음 정류소부터 확인합니다. [공식 모바일 경유 목록 보관본](../../manse_route_registry_20261125/manse_route_stations.csv)

| 산출물 | 활용 범위 |
| --- | --- |
| [관측 출발](observed_departures.csv) | 운행일·방향·정류소별 출발시각. 직전 출발과의 간격은 같은 운행일과 정류소 안에서 계산합니다. 실제 시각이 다음 날인 기록도 운행 기준일과 함께 유지합니다. |
| [정류소·일자 가용성](stop_day_availability.csv) | 이벤트 반환, 결과 없음, 요청 오류, 응답 이상, 기타 응답 코드, 미수집을 구분합니다. 기록이 없는 조합의 출발 건수와 간격은 공란입니다. |
| [일자·방향별 관측](direction_day.csv) | 응답 상태의 정류소 수와 관측된 출발행 및 방향 구간 수입니다. 방향 구간은 운행일·방향 안에서 차량 ID와 GBIS 회차 순번을 조합해 중복을 제거합니다. |
| [분석 요약](analysis_summary.json) | 입력 경로, 분석 날짜 범위, 관측 건수, 결과 파일 해시와 별도의 공고 시간표 참조입니다. |

화성도시공사의 **11월 1일 시행 공고표**에는 바이오밸리와 수원역 각 22개 출발 예정이 있습니다. 이 표의 원 행과 예외 비고는 별도 출처에 있습니다. 관측 자료에는 다섯 지점의 실제 기록을 표시합니다. 빈 응답이나 조회 실패의 결행 여부는 미확인입니다. [11월 1일 공고 시간표](../../manse_public_schedules_20261125/h404_published_terminal_departures_20261101.csv)

## 재생성

프로젝트 루트에서 아래 명령으로 기준 자료만 분석할 수 있습니다.

```powershell
python data/followup/service/rolling_observations/h404/build_observations.py
```

신규 일자별 응답 파일을 합칠 때는 `--raw <JSONL 경로>`를 반복해서 전달하거나 `--raw-dir`로 일자별 완결 파일 폴더를 지정합니다.

```powershell
python data/followup/service/rolling_observations/h404/build_observations.py --raw-dir data/followup/service/rolling_observations/daily/h404 --through 2026-12-07
```

`--through`로 완료될 예정인 날짜까지 표시하면 아직 조회되지 않은 행은 `not_collected`로 남습니다. 중복 조회가 있으면 이벤트가 있는 응답을 우선하며, 응답 상태가 같으면 더 최근 조회를 선택합니다. 완결 폴더 조회 시 부분 파일과 체크포인트는 건너뜁니다. 원 JSONL에는 요청 키 `routeId, stationId, staOrder, sDay`와 GBIS 응답 `payload.response.msgHeader, payload.response.msgBody`를 보존합니다. 요청 실패는 같은 요청 키와 `error` 필드로 남깁니다.