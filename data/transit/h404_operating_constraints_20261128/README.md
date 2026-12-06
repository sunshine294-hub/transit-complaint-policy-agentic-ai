# H404 운영제약 공개 근거와 날짜별 차량 관측

확인일2026-11-28. 실제 H404 운전원 배정표·근무표·기사별 휴게기록은 확보하지 못했습니다. 회사 공개 채용조건, 현행 법정하한, 과거 차량 이벤트를 분리해서 저장했습니다. 차량의 종점 체류를 기사 휴게로 판단하거나 기록 차이를 위법으로 판단하지 않습니다.

## 새로 실제 다운로드한 문서

- **화성도시공사 공고2026-348호, 2026-08-25 운수직 채용공고 PDF**: 576,005바이트, 10쪽. [공식 게시물](https://www.hu.or.kr/user/bbs/BD_selectBbs.do?q_bbsCode=1005&q_bbscttSn=20260825131111091), [공식 PDF 원문](hu_driver_recruitment_attachment.source.pdf), [텍스트](hu_driver_recruitment_attachment.extracted.txt). 1쪽에서 1일2교대 또는 전일제·시차출근 가능·초과 또는 주말근무 가능을 확인했습니다. PDF1쪽을 렌더하여 시각 대조했습니다. **공사 전체 채용조건이며 H404의 특정일 근무표가 아닙니다.** [구조화 조건](operator_employment_conditions.json).
- **국가법령정보센터 현행 본문**: 874,989바이트, 시행2026-09-15·국토교통부령1621호. [공식 법령](https://www.law.go.kr/LSW/lsInfoP.do?efYd=20260915&lsiSeq=289863), [본문 응답](law_current_body.source.html), [제44조의6 추출](article44_6.extracted.txt). [법정하한 JSON](statutory_lower_bounds.json)에 실제 로스터가 아닌 하한 규칙으로 기록했습니다. 일부 추정 article endpoint는404였고 실제 본문은 `lsInfoR.do`에서200으로 확보했습니다.
- **화성도시공사2024-12-30 첨단 운행관리 솔루션 보도**: [공식 원문](https://www.hu.or.kr/user/bbs/BD_selectBbs.do?q_bbsCode=1006&q_bbscttSn=20241230174944149). 운전자별 운행시간·휴게시간 노무관리 기능을 개발했다고 설명합니다. **기관이 관리기능을 보유한다는 근거이며 실제 H404 기록을 받은 것은 아닙니다.**
- 공공데이터포털 화성시 인가현황 카탈로그 및 공사 노선안내를 재조회했습니다. 모두 [수집기록](acquisition.json)에 URL·상태·크기·해시가 있습니다. 기관 문의·신청·개인 로그인은 전송하지 않았습니다.

## 법정하한 적용 범위

제44조의6 제1항은 시내·농어촌·마을버스의 운수종사자에게 1회운행 후 최소10분, 운행2시간 이상이면15분, 4시간 이상이면30분을 규정합니다. 종점에서 휴식 없이 회차하는 경우 운행경계는 기점복귀까지일 수 있습니다. H404는 공개 노선유형13 일반형시내버스로 확인되어 이 시내버스 범주와 대조했습니다.

제4항은 이전 근무 마지막 운행 종료에서 다음 근무 첫 운행 시작까지 일반 노선은8시간, 광역급행/직행좌석은10시간을 규정합니다. 제2항의 조례 기반 탄력규정은 **마을버스** 대상으로, H404에 자동 적용하지 않았습니다. 종점별로 반드시10분 차량이 정차해야 한다는 제약으로 바꾸거나, 차량별 밤사이 간격을 동일 운전원의 휴식으로 계산하지 않았습니다. 실제 운전원 연결·면허 사업계획·교대·회송·기사별 근로시간과 별개입니다.

## 실제 과거 차량 관측의 새 파생 결과

기존11월8~26일19일 보관원문과 이번 시간표 담당이 **새로 수집한11월27일124순번·2,729이벤트**를 결합했습니다. [11/27 원문과 수집검증](../h404_essential_schedule_20261128/gbis_h404_2026-11-27.verification.json)을 확인해야 합니다. 기존19일을 재계산한 성과와 새11/27 관측 수집을 구분했습니다.

- [이전19일 재계산](daily_derived_from_prior_archive.csv)
- [신규 확보일11/27 운영 관측](daily_newly_acquired_dates.csv)
- [20일 날짜별 요약](daily_observed_operations.csv): 합계53,625이벤트에서 날짜별 차량토큰 수와 양종점 출발기록 수를 계산했습니다.
- [차량별 방향구간](vehicle_direction_legs.csv): 876행. 종점시각 완전/불완전·역전 상태를 보존하며, 영업운행/승차가능성은 확인되지 않았습니다.
- [종점 이벤트 간격](observed_terminal_event_gaps.csv): 계산가능796행. 수원은 같은 차량·회차의61도착→61출발, 바이오는 같은 차량·연속회차의124도착→다음1출발입니다. 누락·역전은 공란과 상태를 남겼습니다. **장시간 간격은 공차·대기·교대·운행공백 등 원인을 구분하지 못합니다.**

차량 ID는 안정적 SHA256 가명토큰으로 출력하고 번호판은 출력하지 않습니다. 일중 고유차량은 동시운행대수·인가대수와 다릅니다. 인가대수5대·인가거리61.1km는 [기존 공식2026-02-01 자료](../../followup/processing/h404_public_alternatives_20261126/operations/hwaseong_h404_license_20260201.csv)에 있으며11월 일별배정표가 아닙니다. 20일 관측에는 날짜별5~6개 차량토큰이 있으나 교체·정비·차량ID변경 사유는 확인하지 못했습니다.

## 검증과 재현

```powershell
python data/transit/h404_operating_constraints_20261128/acquire_sources.py
python data/transit/h404_operating_constraints_20261128/build_operating_evidence.py --source data/transit/h404_essential_schedule_20261128/gbis_h404_2026-11-27.csv
python data/transit/h404_operating_constraints_20261128/verify_operating_evidence.py
```

[생성 검증](verification.json)은 입력해시·중복키·상충·이벤트합계·운전원필드 결측 보존을 검사합니다. [독립 검증](independent_verification.json)은 생산기 함수를 불러오지 않고 원 CSV를 다시 읽어 날짜별 이벤트수·차량수·양 종점 출발수를 대조합니다. 검증 통과는 파생자료 정확성에 관한 것이며, 실제 배정표·기사를 확보하거나 운영안의 실행가능성을 확정한 것은 아닙니다.
