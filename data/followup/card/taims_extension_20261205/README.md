# TAIMS 추가 학습이력·신규 시험일 수집

대상은 공식 `data_id=20006`의 교통카드 대중교통 이용정보입니다. 원본과 카드 단위 코호트는 `data/private/`에만 보관하고, 이 폴더에는 재현 코드와 집계 검증 결과만 저장합니다.

## 날짜와 파일목록

- 추가 과거 이력: 서비스일 2026-10-05~2026-10-18, 연속 14일.
- 신규 시험 자료: 서비스일 2026-11-30~2026-12-01, 연속 2일.
- 2026-12-05 조회한 공식 목록의 최신 서비스일은 2026-12-01입니다. 12월 2일 이후의 자료는 당시 목록에 없었습니다.
- 파일명 `TAIMS_생성일_서비스일.zip`에서 뒤 날짜를 선택 기준으로 사용합니다. 생성일을 통행일로 취급하지 않습니다.
- 공식 출처: https://t-data.seoul.go.kr/dataprovide/trafficdataviewfile.do?data_id=20006
- 파일 다운로드는 공식 페이지가 연결한 `/dataprovide/download.do?id=...`를 사용하며, 인증이나 접근제한을 우회하지 않습니다.
- [available_files.json](available_files.json)은 확인 당시 목록과 수집 시각, [selection.json](selection.json)은 선택한 16일의 파일 ID·원본 URL·날짜를 기록합니다.

## 실제 저장 위치와 검증

- RAW ZIP: 기존 `data/private/교통카드_개인승하차_서울TAIMS/`에 신규 날짜 파일만 추가합니다.
- 추가 코호트: `data/private/taims_extension_20261205/cohort/YYYYMMDD.parquet`.
- 기존 42일 코호트 폴더의 `cohort_key.bin`을 읽어 동일하게 토큰화합니다. 기존 파일을 수정하거나 새 비밀키를 생성하지 않습니다.
- 코호트 선택 규칙은 기존과 동일한 `TRCR_ID` 접두사 정규식 `^A[ABCD]`입니다. 대표성 있는 무작위 승객 표본으로 해석하지 않습니다.
- 추가 10월 자료의 split은 `train_history`, 신규 11월 30일·12월 1일은 `new_test`입니다. 기존 train·validation·test를 덮어쓰지 않습니다.
- 원본 다운로드는 3개 동시 작업으로 수행하며, 파일을 시작할 때 파일 크기 외에 8GiB 여유 공간이 있는지 확인합니다. 원본은 SHA-256·ZIP 전체 멤버 CRC를 검증합니다.
- 원본 일별 결과는 `days/YYYYMMDD.json`, 파생 코호트 결과는 `cohort_days/YYYYMMDD.json`에 기록합니다.
- [acquisition_summary.json](acquisition_summary.json)과 [cohort_summary.json](cohort_summary.json)은 각 작업이 끝난 뒤 작성됩니다. [verification.json](verification.json)은 16일 전체 파일의 현재 SHA·크기·ZIP 멤버 메타데이터, 코호트 날짜·split·스키마, 저장 여유를 다시 확인한 결과입니다. 파일 존재 여부와 `status`를 확인해 실제 완료 상태를 판단하십시오.

## 재현

프로젝트 루트에서 실행합니다. 이미 검증된 날짜는 상태·크기를 대조해 재사용합니다.

```powershell
python data/followup/card/taims_extension_20261205/acquire.py
python data/followup/card/taims_extension_20261205/build_cohort.py
python data/followup/card/taims_extension_20261205/verify_extension.py
```

`supervise_cohort.py`는 다운로드와 동시에 SHA·CRC 검증이 끝난 날짜부터 코호트로 변환하는 대안 실행기입니다. 일반적인 재현에서는 `build_cohort.py`와 둘 중 하나만 실행합니다.

이 자료는 카드 단위의 관측된 대중교통 구간 자료입니다. 카드 한 개를 사람 한 명으로 해석하거나, 최종 하차 정류장을 활동 목적지의 정답으로 취급하지 않습니다. 환승 통행 구성·모델 학습·새 시험일 평가는 별도 단계입니다. 목적지 예측에 사용하는 과거 이력은 해당 예측시각 이전에 종료된 통행으로 제한해야 합니다.

## 완료 결과

16일 모두 RAW SHA-256·ZIP 전체 6개 멤버 CRC가 통과했습니다. 저장 후 독립 검증에서도 16일 전체 파일의 SHA-256·크기·ZIP 멤버 메타데이터와 파생 코호트의 날짜·split이 일치했습니다(`verification.json: status=PASS`).

- 추가 RAW 합계: 7,940,187,806바이트(약 7.40GiB).
- 추가 RAW에서 검사한 DX 행: 178,457,169행.
- 파생 코호트: 170,070행. 과거 이력 146,432행, 신규 시험일 23,638행입니다.
- 승하차 필드와 시각 순서가 유효하고 승객 수가 1인 코호트 행: 165,909행.
- 유효 단일승객 코호트의 고유 카드 토큰: 15,480개. 이 값은 고유 사람 수가 아닙니다.
- 기존 42일 코호트의 카드 집합과 겹치는 신규 시험일의 유효 카드: 11월 30일 4,662개, 12월 1일 4,721개입니다. 기존 비밀키의 동일 fingerprint를 확인했습니다.
- 최종 검증 당시 C 드라이브 여유: 14.669GiB. 8GiB 여유 조건을 충족했습니다.

코호트의 `valid_od`는 승하차 필드·시간 순서·24시간 이내라는 데이터 점검입니다. 실제 활동 목적지나 환승의 공간적 가능성이 검증됐다는 뜻은 아닙니다.
