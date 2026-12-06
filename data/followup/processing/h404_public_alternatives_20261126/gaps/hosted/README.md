# 노트북과 독립적인 GBIS 44건 수집

이 폴더의 수집기는 GitHub 호스팅 러너에서 실행할 수 있습니다. `priority_future_targets.csv`는 원래 우선 조사표와 동일하며 노선·정류소·순번·운행일의 고유 조합 44개를 담습니다. 수집기는 44개 키 전체의 SHA-256 `5e97a77a3176c556148ee9fd8e9e064a8a88eebadb745e3633a6dd288651e283`을 확인한 뒤 실행합니다. 대상 CSV 원본 바이트의 SHA-256은 `fc736f1e788d786d782be243876baf49fd0111c7e4ebbda2c01c9337a6e063b0`입니다. [수집 대상](priority_future_targets.csv)

| 운행일 | KST 첫 실행 예정 | 7일 창 마지막 날 | 키 |
| --- | --- | --- | ---: |
| 11월 28일 | 11월 29일 07:30 | 12월 5일 | 11 |
| 11월 29일 | 11월 30일 07:30 | 12월 6일 | 7 |
| 12월 1일 | 12월 2일 07:30 | 12월 8일 | 4 |
| 12월 5일 | 12월 6일 07:30 | 12월 12일 | 11 |
| 12월 6일 | 12월 7일 07:30 | 12월 13일 | 7 |
| 12월 8일 | 12월 9일 07:30 | 12월 15일 | 4 |

## 조회 조건과 기록

- 한국 표준시로 운행일 다음 날 07:15부터 운행일 7일 뒤 자정 직전까지 조회합니다. 워크플로의 2026년 실행 범위는 11월 29일~12월 15일입니다. GitHub 일정에는 연도 칸이 없고 Python에서 CSV의 고정 연도를 확인합니다. 기간 밖에는 GBIS 요청과 결과 파일 생성이 0건입니다. [GitHub 예약 실행 문서](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)
- 유효한 이벤트를 확보하면 해당 키의 조회를 종료합니다. 코드 4는 같은 KST 날짜에 중복 요청하지 않고 다른 날짜에 한 번 더 시도합니다. 두 날짜의 코드 4를 넘기지 않습니다. 지역별로 다른 응답이 의심되는 경우에도 코드 4를 수집 결과 없음으로 기록합니다. 일반 통신·HTTP 실패는 키별로 30분 이후 다른 실행에서 당일 한 번 더 시도할 수 있습니다. 07:30 정규 조회 외에 12:30 KST 복구 실행을 두었습니다. 코드 4, 통신·HTTP 실패, 응답 형식 오류, 조회 전 기한 경과를 각각 남깁니다. 결과 없음이나 오류의 의미는 자료 상태입니다.
- 실제 요청 응답은 키·획득 시각·정류소 시각과 상태를 JSONL 한 줄로 기록합니다. 노선·정류소·경유 순번·운행일과 유효한 타임스탬프를 검사하고, 자정 이후의 실제 날짜를 유지합니다. 차량 식별자 등을 제외한 정규화 형식은 현재 로컬 분석의 `priority_future_responses.jsonl`과 호환됩니다. HTTP 401·403·429 응답을 받으면 해당 KST 날짜 동안 추가 조회를 멈춥니다. 조회 중 인터럽트나 연속 실패 3회에서는 현재 실행을 중단합니다. 앞서 기록한 줄은 보존되고 다음 실행은 해당 파일을 읽어 재개합니다. 끝줄이 끊긴 경우에는 저장 단계에서 검증을 거쳐 마지막으로 완결된 줄 이후만 잘라냅니다.

## 전용 비공개 GitHub 저장소에 설치하는 파일

- 새 전용 비공개 저장소의 기본 브랜치에 [수집기](collect_priority.py), [정확한 대상 CSV](priority_future_targets.csv), [.github 워크플로](.github/workflows/collect-priority-gbis.yml)를 이 폴더와 같은 상대 경로로 둡니다. 워크플로는 저장소의 비공개 여부와 기본 브랜치를 검사합니다. Python 표준 라이브러리와 GitHub 러너 기본 도구를 사용합니다. 워크플로의 자체 토큰에 해당 저장소의 `contents: write` 권한이 필요합니다. [Actions 권한과 저장소 정책](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/enabling-features-for-your-repository/managing-github-actions-settings-for-a-repository)
- 예약 실행과 수동 실행은 저장소 내 하나의 동시 실행 그룹을 사용합니다. 기존 Windows 예약 작업이 같은 44개 조합을 수집하고 있으면 둘 중 한 실행 주체를 사용합니다. 기존 성공·실패 기록이 있다면 클라우드 수집 전에 같은 자료 브랜치에 합친 로그를 준비해서 조회 중복을 막을 수 있습니다.
- 실행 때 `h404-data` 브랜치를 가져옵니다. 브랜치가 없으면 별도 빈 이력에서 시작하고, 실제 조회 행이 추가된 경우에만 `priority_future_responses.jsonl`을 커밋합니다. 첫 생성과 이후 갱신은 일반 push로 수행합니다. 원격 브랜치가 먼저 바뀌면 push가 실패하며 결과를 덮어쓰지 않습니다. 수집 중 일부 요청이 실패해도 저장 단계를 수행합니다. push가 막히면 같은 비공개 저장소의 GitHub Actions에 30일 복구 아티팩트를 남깁니다. 아티팩트를 받았다면 다음 실행 전에 브랜치 자료와 병합할 수 있습니다. 러너 자체가 강제 종료되면 이전 정상 커밋까지 복구됩니다. [GitHub 아티팩트 보존 설정](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/remove-workflow-artifacts)
- GitHub 예약 실행은 기본 브랜치 최신 커밋을 사용하고 지연될 수 있습니다. 정해진 시간에 실행하지 못한 키는 다음 실행이 7일 창 안에서 다시 확인합니다. 최초 원격 실행 후에는 실제 GBIS 접근, 자료 브랜치 갱신, 최종 상태를 GitHub 실행 로그로 확인할 수 있습니다. [예약 실행 시간·시간대 문법](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#onschedule)

## 내려받기와 기존 로컬 자료에 병합

`h404-data`의 `priority_future_responses.jsonl`을 별도 파일로 내려받습니다. Windows PowerShell에서 텍스트를 리다이렉트해 인코딩을 바꾸는 대신, 브랜치 파일의 원래 바이트를 보존하는 다운로드를 사용합니다. `Get-FileHash -Algorithm SHA256` 결과를 GitHub 실행의 저장 단계 `sha256sum`과 대조합니다. 복구 아티팩트를 쓰는 경우 압축을 푼 실제 JSONL의 해시를 비교합니다.

기존 결과가 있으면 두 입력을 모두 넘기고, 아직 없으면 다운로드한 입력만 넘깁니다. `merge`는 대상 밖 키와 끊긴 입력 줄을 거부하고, 시각·응답이 일치하는 동일 요청을 제거해 새 파일을 생성합니다. 구버전 때문에 타임스탬프와 응답이 없는 미시도 중지 표시는 건수를 보고하고 제외합니다. 두 입력을 수정하지 않습니다. 성공 기록은 과거 오류보다 우선합니다.

```powershell
python -B hosted/collect_priority.py merge --output priority_future_responses.incoming.jsonl priority_future_responses.cloud.jsonl priority_future_responses.jsonl
python -B hosted/collect_priority.py status --state priority_future_responses.incoming.jsonl
```

직접 검증한 병합 파일을 로컬 분석의 `priority_future_responses.jsonl` 경로에 반영한 뒤 `python -B priority_gap_evidence.py`를 인수 없이 실행하면 현재 관측만으로 표를 갱신합니다. `status`는 키별 판정을 표시하며 네트워크를 사용하지 않습니다. 네트워크를 사용할 시 실제 응답은 데이터가 나온 뒤에만 기록하므로 빈 자료나 테스트 데이터를 분석에 보태지 않습니다. [기존 분석](../priority_gap_evidence.py)

이 구성의 로컬 테스트는 이 폴더에서 `python -B -m unittest -v test_collect_priority.py`로 실행합니다. 테스트 응답은 외부 저장 없이 임시 테스트 경로에서만 사용합니다. GitHub에 배포한 뒤 첫 대상 날짜 전에는 수동 실행으로 조회 0건을 확인할 수 있습니다. 실제 GBIS 조회 시험은 11월 29일 07:15 이후 첫 11개 대상의 결과와 해시를 확인합니다. [테스트](test_collect_priority.py)
