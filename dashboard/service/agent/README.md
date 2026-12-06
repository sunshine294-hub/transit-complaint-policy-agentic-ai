# H404 대화 에이전트

## 2026-12-01 최신 시뮬레이션 연결

`compare_fictional_corridor`는 통합 화면과 같은 `shared-scenario.js` → `scenario-model.js` 계산기를 사용합니다. 엔진은 `shared-cohort`, 엔진 버전은 결과의 `engineVersion`에 기록합니다. 기본 조건은 수요 120명·발생 60분·관측 120분·보행 5분·편도 6km·차량 4대이며, 기준/변경 문서와 공통 조건 및 계산 소스 해시를 저장합니다.

- 입력: `changes`(운행 조건 변경), `baseline`(기준 운행 조건), `common`(공통 수요·시간·OD), `scene`/`scenarioScene`(기준/변경 도로·시설 문서). 말하지 않은 개별 도로 속도와 신호 위상을 보존합니다.
- `population`·`tripRate`·별도 `returnRoute`·`travelFraction` 등 이전 모형 전용 입력은 지원하지 않는 입력으로 반환합니다. 수요는 `common.demand`로 명시합니다. 두 안의 수요·OD·관측시간은 동일합니다.
- 신규 저장값은 버전·입력 구조와 같은 계산기 재계산의 전체 지표/변화량 일치를 확인한 후 화면에 적용합니다. 저장 레코드는 읽을 때 SHA-256 digest를 검증하며 불일치는 `verified:false`입니다.
- 이전 엔진의 저장 실행은 원본 지표를 읽기 전용으로 보여 주며 최신 모형으로 변환하지 않습니다.
- 최신 화면 `/vulnerability_map/town3d/simulation.html`의 자연어 비교는 현재 기준/변경 문서와 공통 조건을 `/api/agent`에 보내며 `useModel:false`로 외부 모델을 끕니다. 요청 동안 입력을 잠그고 응답과 재조회한 저장값의 일치도 확인합니다. 숫자·단위 기반 규칙 해석이며 AI 해석 정확도를 검증한 기능이 아닙니다.
- 예시: `차량 4대에서 6대로 바꿔 비교해 주세요`. 기준 4대와 변경 6대를 구별하며, 누적 대기·관측 대기·미탑승 및 전체 처리 시 평균을 반환합니다. 실제 교통 정책 효과로 해석하지 않습니다.

검증 명령: `node dashboard/service/agent/verify-shared-scenario.cjs`, `node --test vulnerability_map/town3d/shared-scenario.test.cjs vulnerability_map/town3d/simulation-run-link.test.cjs`. 아래 2026-11-27 기록의 이전 모형 계약과 구별합니다.


2026-11-27 구현. [원계획](../../../plan/만세구_H404_AI_에이전트_구축_계획.md)의 기존 Node·SQLite와 JS 산식을 재사용합니다. 외부 패키지 설치는 필요하지 않습니다.

## 실행

프로젝트 루트 PowerShell에서 실행합니다. 기존 서비스를 재사용할 때에는 새 코드가 반영되도록 재시작해야 합니다.

```powershell
$env:MANSE_PORT = '8771'
$env:MANSE_AGENT_MODE = 'local_demo'
node dashboard/service/server.cjs
```

화면: http://127.0.0.1:8771/dashboard/#agent . 주민 전용 진입은 /dashboard/resident.html 입니다. local_demo와 agency 모드는 기관 도구를 허용하고 resident 모드는 기관 도구를 차단합니다. 브라우저가 보낸 role은 권한 근거가 아닙니다. 로컬 시연 모드이며 외부 공개용 인증은 포함하지 않습니다.

모델은 GEMINI_API_KEY 또는 GOOGLE_API_KEY 서버 환경변수로 연결합니다. 키를 브라우저 코드나 채팅에 넣지 마십시오. MANSE_AGENT_MODEL 기본값은 gemini-3.5-flash-lite입니다. 2026-11-28부터 서버는 시작할 때 프로젝트 루트 .env의 GEMINI_API_KEY·GOOGLE_API_KEY·MANSE_AGENT_MODEL을 (환경변수가 비어 있을 때만) 읽습니다. 키를 바꾸면 서버를 재시작해야 합니다. 키가 없으면 규칙 기반으로 동작하며 그 상태를 응답에 표시합니다.

## 사용하는 순서

1. 이용자 진단 화면에서 출발·도착 정류장(경유 순번), 요일과 시간을 선택합니다. 같은 이름의 왕복 정류장은 별도 후보로 유지합니다.
2. 에이전트 패널에서 “토요일 14시 50분까지 도착하고 싶습니다”라고 입력하거나 “선택한 이동 진단”을 누릅니다. 누락 조건은 추가 질문으로 반환합니다.
3. 수치 카드와 출처를 확인하고 민원 초안을 수정해 내려받을 수 있습니다. 저장된 사례 ID를 유지하여 추가 질문과 기관 검토를 연결합니다.
4. 기관 검토·배차 비교는 서버가 허용한 모드에서 실행합니다. 개선과 악화, 운영 제약의 미확인을 함께 표시합니다.
5. 가상 차량 수·정원·좌석을 바꾸어 비교하고 검증된 실행 ID 링크로 3D를 엽니다. 3D는 서버에서 실행을 다시 조회해 설정을 검증합니다. 정량 모형과 승객 동작 시연은 별도입니다.

## API와 계약

- POST /api/agent: {message,caseId?,context?,action?,args?}. action은 등록된 도구명만 허용합니다. 직접 도구 실행과 자연어 경로 모두 서버 인자를 검사합니다.
- GET /api/agent/status: 서버 모드, 허용 도구, 키 설정 여부, 모델, 실행 한도, 누적 사용량과 추정 비용.
- GET /api/agent/runs/:id: 입력·결과·자료/엔진 버전·출처·digest·verified와 caseId.
- GET /api/agent/cases/:id: 확정 조건과 마지막 응답.

응답의 results에는 status/data/sources/dataVersion/modelVersion/scope/assumptions/warnings와 runId가 있습니다. metrics는 runId 및 data 안의 path를 참조하며 브라우저도 원값 일치를 확인합니다. 모델의 수치 산문은 카드나 검증 실행으로 저장하지 않습니다.

도구 10개: get_dataset_status, resolve_route_stop, get_transit_evidence, query_vulnerable_cells, analyze_h404_journey, evaluate_dispatch_candidates, review_cases, compare_fictional_corridor, prepare_3d_view, get_policy_evidence.

get_transit_evidence는 저장된 예측만 조회하며 공식 교통 API의 수집을 호출하지 않습니다. 관측과 수요는 total/returned/truncated를 표시하며 집계 단위를 보존합니다. 정책은 보관 공식자료로 현행 운영·자격 미확인 상태를 유지합니다. 토요일 종점 간 모형 외에는 미검증으로 반환합니다.

## 모델과 하네스

Gemini Interactions REST API를 사용합니다. store:false, 응답 비스트리밍, 출력 상한 2,048토큰을 적용합니다. 모델에는 구조화한 조건과 요약 결과만 보내고 경험·목적·민원 원문은 전송하지 않습니다. 이름/연락처/차량 식별자 등은 지정한 패턴으로 제거하지만 사용자가 자유 입력에 민감정보를 적지 않도록 화면에서 안내합니다.

요청당 도구 6회, 모델 왕복 3회, 후보 20개, 15초 제한과 누적 추정 비용 5달러 상한을 적용합니다. 모델 사용량 누락이나 네트워크 오류는 미측정 비용 예약을 남기고 규칙 경로로 전환합니다. 동시 요청은 직렬화해 예산 경쟁을 막습니다. 공급자 토큰 사용량과 로컬 추정 비용은 실제 청구서 금액과 구분합니다. execution의 modelToolCount/modelToolRunIds로 모델이 선택해 실행한 도구를 규칙 전환 결과와 구분합니다.

2026-11-27 [공식 모델 문서](https://aistudio.google.com/docs/models/gemini-3.5-flash-lite), [함수 호출](https://aistudio.google.com/docs/function-calling), [Interactions](https://aistudio.google.com/docs/interactions-overview), [토큰 제한](https://aistudio.google.com/docs/thinking#token-limits)을 확인했습니다. Standard 추정 요율은 입력 백만 토큰당 $0.30, 사고 포함 출력 $2.50입니다. [공식 가격](https://aistudio.google.com/docs/models/gemini-3.5-flash-lite#pricing). 별도 tool-use 토큰은 보수적 입력 요율로 추가 추정하며 실제 청구 포함 여부는 미확인입니다.

agent_cases/agent_runs/agent_executions 테이블을 기존 SQLite에 추가합니다. 원문 채팅 전체는 저장하지 않지만, 패턴 제거 후의 경험 진술·사례 입력과 결과는 로컬 DB에 남습니다. 기존 scenario_runs 수동 저장과 별도의 서버 계산 기록입니다. getRun verified는 계약 검사를 통과한 기록이며 3D 적용에는 complete·fictional·도구 종류도 추가로 검사합니다.

## 검증

```powershell
node dashboard/service/verify-agent.cjs
node dashboard/service/verify-agent-intents.cjs
node dashboard/service/verify-agent-http.cjs
node dashboard/service/agent/verify-analysis.cjs
node dashboard/service/agent/verify-provider-boundaries.cjs
node dashboard/verify_agent_ui.cjs
node dashboard/service/verify.cjs
node dashboard/verify_mobility.cjs
node vulnerability_map/town3d/simulation-model.test.cjs
node vulnerability_map/town3d/passengers.test.cjs
```

실제 모델 키 설정 후 한정된 모의 이동 조건으로 외부 함수 호출을 검사합니다. 실제 비용이 발생할 수 있습니다.

```powershell
node dashboard/service/probe-agent-model.cjs
```

키가 없으면 NOT_RUN/exit2, 외부 모델이 도구를 선택하고 서버 실행을 완료한 경우만 PASS로 기록합니다. 결과는 evaluation/real-model-probe.json에 저장합니다. 실제 키 없이 이를 실행한 결과는 NOT_RUN이었습니다.

현재 고정 모의 평가 50/50, 로컬 규칙 의도/시각 평가 20/20, 분석 30/30, 모델 경계 모의 21/21, HTTP 16/16, UI 계약 23/23을 통과했습니다. evaluation/results.json과 intent-results.json에 전체 결과가 있습니다. 모의50의 로컬 handle 지연 P95는 38.58ms(50표본)이며 외부 모델·HTTP·브라우저 시간을 포함하지 않습니다. 실제 모델 정확도와 15초 종단 지연 목표는 검증하지 못했습니다.

실제 브라우저 접근 호스트가 연결되지 않아 렌더링과 3D 실제 화면 검수는 미완료입니다. 실제 교통 API 정상 실수신도 이번 작업에서 확인하지 않았습니다. [구현·검증 기록](../../../plan/2026-11-27_AI_에이전트_구현_검증기록.md)을 함께 확인하십시오.

발표용 고정 도구 시연: 서버 실행 후 `node dashboard/service/demo-agent.cjs`를 사용합니다. 생성한 사례·실행·출처를 evaluation/demo-session.json에 보관하며 외부 모델은 호출하지 않습니다.
