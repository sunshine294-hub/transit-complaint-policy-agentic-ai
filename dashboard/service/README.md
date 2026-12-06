# 공통 노선 DB와 실시간 도착예측

## 이동 성공 기준과 실제 결과 검증 (2026-12-06)

### 현재 채택된 개선 모델

현재 서버는 `journey-reliability-upgrade.cjs`에서 동결된 `observed-fixed-beta-confirmation4-v5`를 읽습니다. 판정 가능한 날짜가 3일 이상이면 `p=clip((충족일+0.1)/(판정일+0.2), 0.025, 0.975)`를 사용합니다. 평일·검증된 7개 직접 구간·6~22시 30분 간격·총시간 상한 60/90/120분·첫 대기 상한 15/30/60분 또는 미설정·접근/하차 보행 0분 조건에 한정합니다. 그 밖의 경로·환승·주말·시간 조건은 기존 추정기를 유지합니다. 선정 자료 상한 11/26 이전 질의에도 새로 선택한 설정을 소급하지 않습니다. 운영의 과거 관측 상한은 12/04로 유지하며, 등록 당시 사용 날짜·지문·버전을 고정합니다.

4차의 새 타깃·날짜 조합 확인에서 3일·3,312개 동일 조건의 날짜평균 Brier가 0.047144→0.041369로 12.25% 감소하고 Log loss도 23.86% 감소했습니다. 비교·확인 6일 누적은 6,624조건에서 11.51% 감소했습니다. 주확인 3구간과 이전 보조검증 4구간을 분리합니다. H404 28→61의 보조 개선은 0.289%로 작으므로 집계 12.25%를 이 구간의 개선율로 표시하지 않습니다. 자료와 여러 질의는 날짜·차량을 공유하므로 실제 승객 성공확률이나 장기 보정 신뢰성의 증거로 바꾸어 설명하지 않습니다.

이전 1~3차는 채택 기준 미달·악화로 보존했고, HGB 모델은 적용하지 않았습니다. 아래의 최초 Beta(1,1) 구현과 토요일 Brier 0.3467은 초기 기록이며 현재 평일 확인 결과와 직접 비교할 수 없습니다. [채택 설정과 근거](../../data/transit/journey_reliability_improvement_20261206/accepted-model.json) · [확인시험 불변 보고서](../../data/transit/journey_reliability_improvement_20261206/adoption-snapshot/phase4-time-report.json) · [누적 불변 보고서](../../data/transit/journey_reliability_improvement_20261206/adoption-snapshot/phase4-cumulative-report.json).

`node data/transit/journey_reliability_improvement_20261206/accept-improvement.cjs`는 기존 동결 소스·확인 점수·안전조건을 검사한 뒤에만 채택 파일을 생성하며, 다시 실행해 기존 채택 시각을 바꾸지 않습니다. 원래 평가 재실행으로 `generatedAt`이 달라지더라도 채택 당시 불변 보고서는 `adoption-snapshot/`에 남습니다.

이용자 화면의 길찾기에서 경로를 선택한 뒤 **시간 조건 확인**을 펼칩니다. 목표 도착시각을 입력해 계산하며, 첫 승차 대기 상한은 **추가 설정**에서 선택합니다. 활성 대기 상한은 접힌 제목에도 표시됩니다. 기본 결과는 짧은 예상 확률과 탑승 가능 여부 미반영 안내이며, 표본·오차·모델 정보는 **계산 근거**에서 확인합니다. **이동 기록**을 펼쳐 조건을 저장하고 이동 후 실제 결과를 입력합니다. Enter는 계산만 수행하고, 저장은 **이동 기록하기** 버튼을 명시적으로 눌러야 합니다. **택시와 비교**는 길찾기 패널 맨 아래에 있습니다.

성공은 도착기한과 설정한 대기 상한을 모두 충족한 경우입니다. 만차 미탑승·환승 놓침은 별도 원인이며, 다음 편으로 조건을 충족하면 전체 이동은 성공일 수 있습니다. 필요한 관측이 없으면 판정 불가, 개인 사유 중단은 제외합니다. 판정 불가는 최초 입력을 이력에 보존한 채 확정 결과로 보완할 수 있습니다. 경로의 승차 인원 참고는 기본 접힘이며, 이동 순서·승하차 정류장·시각은 기본으로 유지합니다. 자료 안내와 모델 검증 자료 패널은 이용자 화면에서 제거했습니다.

`GET /api/journey-validation`, `POST /api/journey-validation/predictions`, `POST /api/journey-validation/{id}/outcome`을 사용합니다. 예측·성공 조건은 고정되고 서버 시각을 기준으로 과거 출발은 사후 등록으로 분류합니다. `requestKey`가 같은 등록 재시도는 중복 관측을 만들지 않습니다. 저장소는 `data/private/journey-validation.json`이며 정적 웹 경로로 제공하지 않습니다. 테스트는 `createService({journeyValidationPath,journeyValidationNow,noComplaintRefresh:true})`로 격리할 수 있습니다.

실제 이동과 운행기록 재생, 사전·사후 등록을 구분합니다. 같은 모델·기준·출발지와 목적지·노선열·한국시간 요일 유형과 시간대끼리 성공률을 비교합니다. 사전 확률과 확정된 실제 결과가 함께 있는 기록만 확률 구간별 평균 예측·실제 성공률·표본 수·95% Wilson 구간·Brier 점수에 포함합니다. 미판정·개인 사유 제외·대기 건수를 별도 표시합니다. Wilson 구간은 독립 시행을 가정하며 차량·날짜의 상관을 보정하지 않습니다.

**2026-12-06 자동 모델 추가:** 확률 산출 방식의 기본값은 ‘운행 관측으로 자동 산출’입니다. 목표 도착·첫 승차 대기 상한을 정한 뒤 계산하거나 이동을 등록하면 서버가 `journey-reliability.cjs`로 계산합니다. 좌석 확률이나 경로 점수를 변환하지 않습니다. 같은 요일 유형의 과거 날짜마다 선택한 노선열 전체를 실제 버스 통과 이벤트로 재생하며 보행 추정과 환승 2분을 고정합니다. 판정 가능일이 3일 이상이면 `p=(충족일+1)/(판정일+2)`로 산출하고, 미관측은 미판정으로 제외합니다. 확률·기준·모델·학습 지문을 등록 시점에 고정합니다. `POST /api/journey-reliability/predict`, `GET /api/journey-reliability/status`가 계산과 수집·평가 현황을 제공합니다.

자동 모델의 대상은 **관측으로 연결된 운행에 조건부인 시간조건 충족**입니다. 예측 `scope=operation_time_only`를 보존하고, 실제 탑승 성공확률과 섞지 않습니다. 자동 모델의 사전 예측은 운행 재생 결과와만 `operationCalibration`으로 비교합니다. 수동 연구용 확률은 기존 실제 이용 검증으로 따로 남습니다. 실제 이용자 결과는 자동 생성하지 않습니다.

추가 공개 GET 18건에서 실제 통과 이벤트 263행·연결 구간 123건을 확보했습니다. 학습 상한은 12/04, 새 12/05는 시험 전용입니다. 시험은 토요일 하루의 고정 질의 6개로 H404 3개가 산출 가능했고 Brier 0.3467로 상수 50% 기준 0.25보다 나빴습니다. 737 3개는 토요일 학습 부족으로 미산출입니다. 현재 탐색 모델이며 보정·성능 우위를 입증하지 않았습니다. [수집·평가 자료](../../data/transit/journey_reliability_20261206/README.md) · [모델 평가 보고서](../../data/transit/journey_reliability_20261206/model-report.json) · [판정·평가 설계](../../plan/2026-12-06_길찾기_성공기준과_확률검증_구현.md).

검사: `node --test dashboard/service/journey-validation.test.cjs vulnerability_map/journey-validation-ui.test.cjs`, `node dashboard/service/verify-journey-validation-http.cjs`.

모델 추가 검사: `node --test dashboard/service/journey-reliability.test.cjs`, `node data/transit/journey_reliability_20261206/collect.cjs --verify`, `node data/transit/journey_reliability_20261206/evaluate.cjs`. 마지막 명령은 고정한 시험의 재현이며 새로운 외부 검증이 아닙니다.

2026-11-28 실시간 보완: 공공데이터 키 경로가 HTTP 403이면 GBIS 공식 모바일 공개 조회(`m.gbis.go.kr/api/stationArrivals`)로 받습니다. 운행 시간대 실수신을 확인했고, 노선 유형별 잔여석·혼잡도 제공 여부를 `seat_provision`·`crowding_provision`으로 붙입니다(일반형 잔여석 0은 null). [실측 기록](../../data/transit/live_field_provision_20261128/README.md) · 주소·장소 검색 `GET /api/geocode?q=`(VWorld, 검증 `node dashboard/service/verify-geocode.cjs`).

2026-11-28 데이터 보완(이전 기록): 실시간 응답에 첫째·둘째 차량의 `first_remaining_seats`/`second_remaining_seats`, `first_crowding`/`second_crowding`를 보존합니다. 잔여석은 0 이상 정수, 혼잡도는 1~4만 인정하고 결측은 null입니다. 화면 표시에 반영했으나 실제 외부 API 재조회는 HTTP 403으로 정상 수신을 검증하지 못했습니다. H404는 보관 노선목록상 일반형(13)으로 공식 잔여석 수 제공 대상 유형에 포함되지 않습니다. [공식 기본요금 자료](../../data/transit/fares_20261128/README.md)와 [공백·수정·검증 기록](../../plan/2026-11-28_시간표_요금_잔여석_대기인원_보완.md)을 추가했습니다. 경로 요금·좌석·대기인원 값은 여전히 null입니다.

RAPTOR 오류 수정 후 검증: `node dashboard/service/verify-routing-suite.cjs`. 기존 DB는 서버 재시작 시 원본에서 확인한 미정차·미운행 승하차 제한을 마이그레이션합니다. 사용자 기록을 보존하며 별도 전체 재생성은 필요하지 않습니다. 기본 경로는 도착시각·환승수의 비지배 집합, 추가 노선 대안은 별도 표시합니다. 도달권은 전체 노선 대안을 포함하고 요일 비교는 선택 노선 기준을 유지합니다. [수정·검증 기록](../../plan/2026-11-28_RAPTOR_오류수정_검증.md)을 확인해 주세요.

Node.js 24.14.1의 내장 `node:sqlite`에서 구현·검증했습니다. 외부 npm 설치는 필요하지 않습니다. SQLite 모듈은 이 Node 버전에서 experimental 경고를 표시합니다.

저장소 루트에서 실행합니다.

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\start-manse.ps1
```

기존 서버가 같은 프로젝트의 최신 인스턴스이면 재사용합니다. `-CheckOnly`는 상태만 확인하고, `-Restart`는 health 식별·작업공간·포트·실행 명령이 일치하는 서버만 교체합니다. 구버전처럼 식별 API가 없는 서버나 다른 서비스는 자동 종료하지 않습니다. 기본 화면은 http://127.0.0.1:8765/vulnerability_map/ 이며 `/`도 취약지도로 이동합니다. `/dashboard/`는 보조 상세 분석 도구입니다.

`build-db.cjs`는 DB를 재생성하는 별도 초기 구축 명령입니다. 기존 사용자 기록이 있는 평상시 실행에는 사용하지 않습니다. 다른 포트는 `start-manse.ps1 -Port 8766`으로 실행할 수 있습니다. 직접 Node로 실행할 때는 다음과 같습니다.

```powershell
$env:MANSE_PORT = '8766'
node dashboard/service/server.cjs
```

## 저장 범위

157개 노선, 3,454개 고유 정류장, 12,650개 경유 순번을 정규화했습니다. 노선 ID와 정류장 ID만으로 결합하지 않고 경유 순번을 보존합니다. 2026-11-01 적용 H404 종점 44편을 4개 요일 유형으로 별도 저장한 예정 출발은 176행입니다. 기존3일 전역 관측에 H40411/8~26의19일50,896행을 중복 제거해 연결한 전체 관측은345,136행, 조회상태는26,341행입니다. 추가 날짜는 H404만 있으며 전 노선19일 자료가 아닙니다. 초기화 때 증분 반영하며 기존 관측·사용자 기록을 보존합니다. 입력 경로·SHA-256·게시/관측/조회상태 구분과 버전을 함께 저장합니다.

경로 응답의 `supplementalEvidence`는 조건부 요금·운행일/정류장/시간대가 일치하는 과거 혼잡·직접 구간시간 분포·수집 당시 좌석/혼잡 스냅샷·수요 대체자료 범위를 제공합니다. 보관 스냅샷에 현재TTL을 부여하거나 실제 대기인원으로 환산하지 않습니다. [추가자료 반영 기록](../../plan/2026-11-28_추가수집자료_DB와경로반영.md)을 확인해 주세요.

예정 출발, 실제 관측, 실시간 예측은 각각 다른 테이블입니다. 관측은 운행일과 실제 도착/출발 일시를 함께 보존하고 자정 이후 초를 86,400보다 크게 저장합니다. 동일 차량이 여러 정류장을 지나간 이벤트의 합을 운행 회차로 해석하지 않습니다. 수요 집계는 원자료 재차 표기 8,928행과 노선 시간대 승하차 96행, 합계 9,024행을 저장합니다. 원노선 ID·정류장/순번·요일·시간·기간·단위·출처·null/0 상태를 보존하며, 노선 집계를 정류장에 배분하지 않습니다. 사용자 비교와 검토 입력은 모의 입력임을 명시해 scenario_runs/reviews에 자료 버전·시각·설정과 함께 저장합니다. 연락처 전용 필드는 수집하지 않으며 자유 입력에 적은 내용은 로컬 DB에 남으므로 화면에 저장 사실을 안내합니다.

## API

- `GET /api/health`: 실행 PID·인스턴스·API 버전·부팅/디스크 코드 해시·재시작 필요 여부, 관측 범위와 보완 자료 상태, 실제 한국어 PDF 렌더링 점검. 외부 GBIS·도로 API의 정상 응답을 보장하는 검사는 아닙니다.
- `POST /api/improvement-scenarios`: `{gridId,walkLimit,slow,from:"12:00",to:"12:15",fleet:5}`. H404 토요일 모형에 보행 연결되는 대표점만 같은 모형 수요로 비교합니다. 기준안·변경안 제약과 악화 시간대를 포함하고 실제 주민 효과를 산출하지 않습니다.
- `GET /api/journey-options`: 정류장·노선·관측일 목록과 경로 계산의 가정/데이터 공백
- `POST /api/journeys`: `{origin:{lat,lon}|{stopId},destination:{lat,lon}|{stopId},departureAt:"2026-11-24T08:00",walkMinutes:15,maxTransfers:2,routeId:null}`. 관측일 RAPTOR 경로·요일 비교·접근/도달 정류장과 저장된 실시간 상태를 별도 반환. 현재 날짜 미확보는 `unknown`이며 과거 기록을 현재 운행으로 대체하지 않음
- `GET /api/status`: DB 버전·입력 해시·범위와 실시간 설정 여부/최신 조회 상태
- `GET /api/routes?q=H404`: 노선 목록/검색
- `GET /api/stops?routeId=233000378`: 경유 순번·방향·승차 가능 여부
- `GET /api/observations?routeId=233000378&date=2026-11-24&sequence=1`: 운행일별 관측과 원본 조회 상태. 최대 2,000행, 전체 건수 별도
- `GET /api/live?routeId=233000378&stationId=233000297&sequence=1`: 저장된 마지막 예측을 읽으며 외부 호출은 하지 않음
- `GET /api/demand?routeId=233000378`: 원자료 수요 집계와 출처
- `GET/POST /api/scenario-runs`: 모의 비교 입력·결과 기록
- `GET/POST /api/reviews`: 모의 검토대장·거리 설정 스냅샷 기록
- 같은 `/api/live`에 `POST`: 사용자가 선택한 정류장·노선·순번의 공식 API를 1회 조회

2026-12-02 경로·택시·운영·보고서의 현재 계약과 검증은 [이동 품질 개선 기록](../../plan/2026-12-02_이동품질_검증과_운영개선.md)에 있습니다. 현행 순번을 과거 DB 순번에 매핑하며, 12/01 일부 구간 보완 관측과 737 평일 두 지점 추정은 원자료 해시를 확인합니다. 737 추정은12/08까지 평일만 적용하고 공식 현행 시간표로 표시하지 않습니다. 택시 자동 부분값은 사용자 확인 총견적과 구분합니다.

12/08은 추가 수집 기한이 아닙니다. 12/10 발표는 기존12/01 관측 사례를 불러오는 `http://127.0.0.1:8765/vulnerability_map/?demo=dec10`으로 재현합니다. 추가 자료 수집 없이 사용할 수 있으며 현재 운행 안내와 구분합니다. [발표 시연 안내](../../plan/2026-12-10_발표시연.md)

## 공식 API와 유효기간

[GBIS 공식 항목조회 매뉴얼](https://www.gbis.go.kr/gbis2014/publicService.action?cmd=mBusArrival)에서 `getBusArrivalItemv2`, `stationId`, `routeId`, `staOrder`, JSON 형식과 응답 필드를 확인했습니다. 서버는 루트 `.env` 또는 환경변수의 `DATA_GO_KR_SERVICE_KEY`를 읽습니다. 브라우저에 키·요청 URL·원 응답·차량번호를 전달하지 않습니다. HTTP 응답 또는 예외에 포함된 원문도 로그로 출력하지 않습니다.

외부 API 호출은 사용자의 수동 조회 또는 선택한 60초 자동 갱신에 한정됩니다. 자동 갱신은 기본 꺼짐이며 운행 자료 탭과 문서가 보이는 동안만 호출하고 3회 연속 실패 시 중지합니다. 같은 키는 최소 30초 간격, 60초 유효기간, 로컬 하루 500회 제한을 적용합니다. 이 제한은 로컬 보호 설정이며 제공처 계약상 허용 한도를 확인한 것으로 해석하면 안 됩니다. 공식 API 이용승인·계정별 할당량은 별도로 확인해야 합니다. 화면의 5초 상태 갱신은 저장된 예측의 유효기간 표시만 다시 그립니다. 브라우저를 닫은 뒤의 백그라운드 수집과 별도 상시 스케줄러는 구현하지 않았습니다.

제공처 `queryTime`은 정보요청 시각이며 예측 생성 시각 자체는 미확인입니다. 서버 요청·수집·유효 시각을 별도로 표시합니다. 오류 뒤에는 마지막 성공 예측을 오래된 값으로 보존하고, 재시도 성공 시 최신 값으로 전환합니다. 결과코드 4는 '결과 없음'이며 실제 미운행으로 확정하지 않습니다.

2026-11-27 샌드박스 실호출은 외부 네트워크 접근 거부(EACCES)였습니다. 이어 권한 확장으로 실행한 비밀정보 없는 단일 정류장 probe는 외부 HTTP403을 받았고 정상 도착예측 결과코드와 예측 항목을 확인하지 못했습니다. HTTP403의 구체 원인은 확정하지 않았습니다. 키 설정은 확인했지만 인증 유효성과 실제 도착예측 성공은 확인하지 못했습니다. DB 조회 HTTP200과 모의 API의 정상→오류→회복은 검증했습니다. 실제 API 성공과 오류복구 모의 검증을 구분합니다.

## 검증

```powershell
node dashboard/service/verify.cjs
```

22개 통합 검증을 통과했습니다. 실제 DB integrity, H404 124순번과 토요일 게시44편, 자정 이후 관측, CSV 인용, 예측 음수 결측, 30초 제한, TTL, 오류 시 값 보존·복구, 결과 없음, 같은 출처 제한과 비밀 파일 차단을 포함합니다. 수요 원형 보존과 한글 비교/검토 저장·조회도 검증합니다. 4회 예측 응답은 테스트용 모의 응답입니다. DB·WAL·실행 로그는 재생성 산출물로 git 추적에서 제외합니다.

## 대화 에이전트 추가

`POST /api/agent`와 사례·검증 실행 조회를 추가했습니다. 실행 모드·Gemini 환경변수·평가 명령·미검증 항목은 [에이전트 설명](agent/README.md)을 확인해 주세요. 기존 서비스를 실행 중이면 새 코드를 사용하도록 재시작해야 합니다.
## 실제 노선 관측 기반 운행안 비교

`GET /api/route-simulation/options?routeId=233000378&date=2026-11-29&direction=up`는 실제 DB와 감사된 부분 관측의 노선·관측일·방향·정류장 순번을 제공합니다. `POST /api/route-simulation/compare`에 반환된 `defaults` 형식으로 기준안·변경안을 입력하면 서버 계산·저장·동일 입력 재계산을 거친 `route_run_...` 기록을 반환합니다. `GET /api/route-simulation/runs/:runId`는 저장 무결성과 현재 자료로의 재계산 일치를 다시 확인합니다. 입력은 노선·관측일·방향·승하차 순번·시간대·보행시간, 두 안의 출발시각 일괄 이동과 추가 출발 목록입니다.

구간시간은 같은 차량·운행회차의 직접 끝점 관측을 사용합니다. 평균 대기는 선택 시간대의 균등한 요청시각 가정이며 실측 승객 대기가 아닙니다. 도착 미연결 편도 승차지점 출발표에서 지우지 않고, 전체 소요시간을 확인하지 못하면 총 이동 평균을 미산출합니다. 추가 출발은 선택 시간대 직접 구간시간 중앙값을 쓰는 가정이며 차량·기사·회차 타당성을 검증한 계획이 아닙니다. 배정·동시 운행대수와 택시 총 시간은 미확인으로 유지합니다.

`route_license_references`와 `route_license_imports`에는 검증된 `data/transit/route_license_20261202/verified_profile.json`을 원본 CSV·원자료 해시와 대조해 적재합니다. `대수_최종`은 A 인가대수, B 공개 운행대수, C 평일 일별 관측 고유차량 중앙값, D 미확보의 구분과 함께 제공합니다. 자료 출처 등급과 노선 매칭 확실성은 별도입니다. 원자료 0은 사유 미확인이고, 기간 중 차량 공유가 있으면 노선 대수를 합산할 수 없습니다. 원본·검증 프로필이 바뀌거나 불일치하면 이전 DB 값을 현재 검증값으로 반환하지 않습니다. 관측 DB의 원래 버전은 변경하지 않습니다.

판단 보조(`decision`): 비교 결과마다 ① 운행 희소 시간대 표시(시간대 출발 0~1편), ② 혜택 인원(정류장 버스 1대당 평균 승차 `boarding_lambda.json` × 시간대 출발 편수, × 1인당 대기 감소), ③ 차량·기사 소요(같은 차량이 같은 정류장을 다시 지나는 시간의 하위 10%를 한 바퀴로 보고 그 안에 몰리는 출발 수로 동시 필요 대수 산정, 하루 최대 동시 운행·인가대수와 비교, 추가 1편 = 한 바퀴 시간만큼 기사 근무), ④ 같은 요일 종류 관측일 전체에 같은 변경안을 적용한 중앙값·범위를 함께 돌려줍니다. 현실 반영: ⑤ 앱(실시간 도착정보)을 보고 나오는 승객의 정류장 대기를 GBIS 도착예측 실측 오차(`data/transit/arrival_reliability_20261204/`, 통과 174,545건)로 계산합니다. 놓치면 다음 버스까지 기다린다고 보고 기대 대기가 가장 작은 여유시간을 고릅니다. 앞 절반 날짜로 정한 여유시간이 뒤 절반 날짜에서도 놓칠 확률 약 5%를 지킵니다. ⑦ 앱 없이 평소 시각을 알고 나오는 승객은 같은 요일 종류 다른 날의 같은 편과 비교한 출발시각 편차로 같은 방식의 여유시간을 계산합니다(129개 노선 뒤 절반 날짜 16,893편에서 놓칠 확률 3.1%). ⑧ 혜택 인원과 기본 도착 분포(`arrival:{mode:'observed'}`)는 `data/ridership/hourly_profile_20261204/hourly_profile.json`(정류소 시간대 승차 > 노선 대표요일 시간대 승차)을 씁니다. 정류소 자료는 예약 작업 `ManseStopHourly`가 2026-12-10까지 30분마다 이어받아 수집합니다. ⑥ 추가 편 구간 소요시간은 그 시각 앞뒤로 가장 가까운 실제 운행 2편씩(90분 이내)의 중앙값을 씁니다. 검증: `node --test dashboard/service/actual-route-decision.test.cjs`.

검증: `node --test dashboard/service/verify-actual-route-simulation.cjs dashboard/service/verify-route-simulation-service.cjs dashboard/service/verify-route-license-reference.cjs`. CSV 검증은 `python -X utf8 data/transit/route_vehicle_counts_20261202/verify_counts.py`와 `python -X utf8 data/transit/route_license_20261202/verify_license_reference.py`입니다.

# VWorld 브라우저 지도 설정

프로젝트 루트의 `.env`에 `VWORLD_API_KEY=발급받은키`를 설정합니다. 이 키는 VWorld에서 도메인에 연결해 사용하는 공개 브라우저 SDK 키입니다. 다른 서비스의 비밀 키와 구분합니다.

`GET /api/vworld/config`는 `{configured, apiKey}`만 반환하며, `.env` 변경을 요청마다 다시 읽습니다. 응답은 `Cache-Control: no-store`이고 기존 localhost·동일 오리진 제한을 적용합니다. `.env`와 서버 소스의 정적 다운로드 차단은 유지됩니다. 키 값이나 키를 포함한 요청 URL을 로그에 기록하지 않습니다.

`node dashboard/service/verify-vworld-config.cjs`와 `node dashboard/service/verify-vworld-http.cjs`로 설정·HTTP 계약을 검사합니다. `probe-vworld.cjs`는 공식 SDK 응답의 키가 제거된 상태만 출력하며, 실제 3D 표시와 타일 수신 성공은 별도로 브라우저에서 확인해야 합니다.

