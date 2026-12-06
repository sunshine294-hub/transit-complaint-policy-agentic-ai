# 교통 민원 해결과 정책 의사결정을 위한 Agentic AI 플랫폼

화성시 만세구 교통 운영데이터 기반 분석 및 정책 지원 시범 플랫폼입니다.

- **바로 보기(공개판):** https://sunshine294-hub.github.io/transit-complaint-policy-agentic-ai/
- 공개판은 화면과 분석 결과 자료만 올린 정적 배포본입니다. 서버가 필요한 기능(민원 저장·승인, 시뮬레이션, 길찾기, 실시간 도착, PDF 문서 출력, 버디)은 공개판에서 동작하지 않고, 아래처럼 서버를 실행하면 모두 쓸 수 있습니다.

## 구성
| 폴더 | 내용 |
|---|---|
| `vulnerability_map/` | 화면(취약지도·민원 작성·기관 업무·민원 처리·시뮬레이션)과 분석 결과 자료(`output/`) |
| `dashboard/service/` | 서버(`server.cjs`): 민원 대장, 노선 시뮬레이션, 길찾기, 정책 감시, 문서 출력 API |
| `data/` | 자료 수집·가공 스크립트와 출처 설명 문서(원자료는 포함하지 않음) |
| `deploy/server/` | Ubuntu 서버 배포 스크립트(Caddy HTTPS·비밀번호 접속) |

## 로컬 실행
Node 24가 필요합니다. 교통 DB(`dashboard/service/transit.sqlite`, 약 4.5GB)와 원자료는 용량·개인정보 문제로 저장소에 없습니다.
```bash
node dashboard/service/server.cjs      # http://127.0.0.1:8765/vulnerability_map/
node --test vulnerability_map/*.test.cjs vulnerability_map/town3d/*.test.cjs
```
API 키(공공데이터·Gemini·VWorld)는 `.env`에 넣습니다. 키가 없으면 해당 기능만 꺼집니다.

## 포함하지 않은 자료
개인 교통카드 원자료, 교통 DB, API 키, 팀 내부 회의록·기관 회신 원문은 올리지 않았습니다.
