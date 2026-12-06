# 만세구 미판정 후보 23개 추가 조회

앞서 확인한 300개 후보 중 비교일 전체가 미판정인 23개를 다시 조사했습니다. 11월 26일 01:02~01:03 KST에 공개 GBIS에서 50개를 추가 조회했습니다. 요청 오류 0건, 결과 없음 47건, 이벤트 반환 3건입니다. 반환된 54행은 340-1 향남부영6단지 순번 108의 11/08·13·15 인접 날짜 관측입니다. [공개 조회 응답](additional_public_responses.jsonl) · [검증](verification.json)

## 새로 확인한 근거

| 확인 방법 | 23개 후보의 결과 | 해석 |
| --- | --- | --- |
| 당초 같은 순번·정시 1시간, 출발기록 | 추가 판정 0개 | 전체 1시간을 앞뒤 출발기록이 둘러싸는 기준을 유지했습니다. |
| 원래 시간대 일부에 겹치는 60분 이상 출발기록 간격 | 17개 후보, 25개 비교일행 | 원래 시간대의 일부에서 실제 두 출발기록을 확인했습니다. |
| 시간대를 최대 15분 이동한 1시간, 출발기록 | 16개 후보에서 60분 이상 | 처음·마지막 출발기록 안으로 들어오는 가장 가까운 1시간을 사용했습니다. |
| 동일 순번 도착 시각만으로 정시 1시간 비교 | 1개 후보에서 60분 이상 | H50-7 화성의과학대학교 순번 2는 11/14 06시대 도착 기록 간격이 116분이었습니다. |
| 이전 대표 순번의 정시 1시간, 출발기록 | 1개 후보에서 60분 이상 | 10번 노선 11/15 10시대 대표 순번에 135분 간격이 있었습니다. 비교 정류장 순번은 별개입니다. |

출발 시각의 두 경계 대체 기준 중 하나 이상에서 60분 이상이 확인된 행은 18개입니다. 정시 1시간 판정은 23개 모두 보류 상태를 유지합니다. [후보별 대체 근거](priority_alternative_candidate_summary.csv) · [비교일별 도착·출발·대표점 근거](priority_historical_boundary_evidence.csv)

H404 경기수협.보건소 순번 111은 11/14 22:21~23:32에 71분 간격이 있었습니다. H404 남양성지 순번 110은 11/08 22:14~23:34에 80분, 11/15 22:18~23:26에 68분 간격이 있었습니다. 각 비교일 마지막 기록이 23:56~23:57에 있어 정시 23시대 전체 비교는 보류됐습니다. 시간대를 3~4분 앞당긴 60분 비교에서는 같은 간격이 확인됩니다. [날짜별 시각과 이동분](priority_historical_boundary_evidence.csv)

## 조회가 비어 있는 날짜와 심야

- 정확히 같은 순번에 대해 3주·4주 전의 같은 요일을 조회한 44개 키가 전부 GBIS 코드 4였습니다. 정류소별 서비스 여부는 보류했습니다. 기존 11/07 전체 71개도 같은 코드였고, 로컬 [광역·좌석형 보관본](../../../service/manse_seat_history_20261125/README.md)은 10월 31일까지이며 해당 23개 후보 노선은 포함하지 않습니다. [이전 주차 조회 근거](older_comparison_coverage.csv) · [광역·좌석형 공식 공개 목록](https://www.data.go.kr/data/15178764/fileData.do) · [GBIS 공개 API 기능표](https://www.gbis.go.kr/gbis2014/publicService.action?cmd=openApiInfo)
- 심야 세 후보의 대상일 전후를 조회한 고유 키 12개 중 9개에 이벤트가 있었습니다. 340-1 향남부영6단지는 11/14 운행일 안에 11/15 00:00·00:48 출발이 들어 있었습니다. 모든 반환 시각을 요청 운행일과 대조해 같은 서비스일에 배치했습니다. 인접 서비스일에서 대상 자정 이후 구간을 복원할 추가 출발 시각은 없었습니다. [인접 조회 근거](adjacent_date_coverage.csv) · [운행일과 달력 자정 비교](midnight_service_date_evidence.csv)
- 시각은 한국시간(KST, UTC+09:00)입니다. 23~24시의 날짜 이동은 `infotm` 운행일과 달력 날짜 차이를 사용했습니다. 원기록의 `arrivalDate`를 평가했으며, 출발이 비었을 때 도착으로 채운 보조열도 따로 계산했습니다. 이 보조열에서 60분 이상으로 새로 판정된 사례는 0개입니다.

## 이후 23개만 다시 수집

토·일·화 1주기에 22개 고유 키를 확인합니다. [고유 대상 44개](priority_future_targets.csv) · [수집일·공개 조회 기한](priority_future_schedule.csv)

| 운행일 | 다음 날 조회 권장 시각(KST) | 조회 수 |
| --- | --- | ---: |
| 11/28·12/05 토요일 | 11/29·12/06 07:30 | 각 11 |
| 11/29·12/06 일요일 | 11/30·12/07 07:30 | 각 7 |
| 12/01·12/08 화요일 | 12/02·12/09 07:30 | 각 4 |

```powershell
# 저장된 HTTP 응답에서 보고서 재생성
python -B data/followup/processing/h404_public_alternatives_20261126/gaps/priority_gap_evidence.py

# 운행일을 지정한 일회 실행
python -B data/followup/processing/h404_public_alternatives_20261126/gaps/priority_gap_evidence.py --capture-on 2026-11-28

# 완료된 대상 운행일을 공개 최근 7일 범위에서 수집
python -B data/followup/processing/h404_public_alternatives_20261126/gaps/priority_gap_evidence.py --capture-due
```

조회는 다음 날 07:15부터 시작합니다. 이벤트가 저장된 키를 재사용합니다. 결과 없음은 같은 날 재호출 없이 다른 날에 한 번 다시 확인하고, 요청 오류는 기한 내 재실행 시 다시 요청합니다. 11월 26일 시험에서는 미래 운행일을 아직 조회하지 않았으며 44개 키 모두 미수집입니다. 새 자료는 `priority_future_responses.jsonl`과 [미래 비교일 판정표](priority_future_evidence.csv)에 기록됩니다. 당시 운행계획 변경 정황이 확인되면 비교 결과에 함께 표시할 수 있습니다. [공식 최근 7일 안내](https://web1.gg.go.kr/contents/contents.do?ciIdx=987266&menuId=1534111)

### Windows 재연결 후 이어받기

예약 설정은 11/29 07:30~12/16 00:00 KST 범위에서 Windows 네트워크 연결 이벤트 10000과 15분 간격 재확인을 함께 사용합니다. 마지막 12/08 운행일은 공개 조회 7일 범위인 12/15까지 재확인합니다. 기존 대상 건수를 유지하고 현재 로그인한 Windows 계정에서 실행합니다. [예약 설정 코드](register_priority_capture.ps1)

2026-11-26 01:57 KST에 기존 Windows 작업을 갱신했습니다. 등록된 작업의 이벤트 선택식이 실제 Windows 연결 기록에 일치했고, 예약 작업의 시험 실행은 종료 코드 0을 반환했습니다. 시험 시점에는 완료된 표적 운행일이 없어서 조회 건수는 0건이었습니다. [실행 로그](priority_capture.log) · [호스팅 패키지와 검증](hosted/README.md)

연결 후 첫 미완료 조회를 바로 시도합니다. 연결 실패·인증 거절·제한 응답이 발생하면 착수한 조회 결과를 보존하고 남은 조회는 다음 실행으로 넘깁니다. 각 완료 응답은 별도 JSONL 행으로 디스크에 기록합니다. 중단으로 마지막 줄이 잘렸을 경우 다음 실행이 이전의 완전한 줄에서 재개합니다. 결과표는 완성된 임시 파일로 교체하며, 네트워크 또는 결과 변경이 없으면 기존 보고서를 재사용합니다. 조회 실패가 남은 실행의 종료 코드는 75이며 `priority_capture.log`와 응답 행의 `capture_state`에서 실패 종류를 확인할 수 있습니다.

`not_collected`는 아직 보존된 조회가 없는 대상입니다. 공개 기한이 지났는지는 [일정의 마지막 조회 가능일](priority_future_schedule.csv)로 확인합니다. 수집 도중 자정을 넘어 기한이 끝난 대상은 요청 직전에 제외하며 `expired_before_submission`으로 실행 로그에 남깁니다.

```powershell
# 예약을 변경하지 않고 연결 이벤트 및 반복 일정 확인
$priorityPython = (Get-Command python).Source
./data/followup/processing/h404_public_alternatives_20261126/gaps/register_priority_capture.ps1 -PythonExecutable $priorityPython -Preview

# 연결 끊김·복귀, 체크포인트, 중복 실행, 조회 날짜 경계 검증
python -B data/followup/processing/h404_public_alternatives_20261126/gaps/test_priority_capture_resume.py -v
```
