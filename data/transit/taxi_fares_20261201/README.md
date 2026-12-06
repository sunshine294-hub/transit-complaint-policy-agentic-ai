# 택시 비교 운임 근거

확인일: 2026-12-01. [경기도 택시이용 요금 현황](https://www.gg.go.kr/opendata/openDataContent.do?gg_content_idx=11896&decodeIdx=5101), 2026-10-30 게시. 본문은 현행 운임의 시행일을 2023-07-01로 명시합니다.

- `gg-current.source.html`: 확인한 공지 본문.
- `taxi-rules.hwpx`: 공지 첨부 ‘택시이용 요금 안내 공고문(도보서식)’, [공식 첨부](https://www.gg.go.kr/cmmn/download.do?idx=905235).
- `taxi-rules.extracted.txt`: HWPX의 Contents/section XML을 추출하고 대조한 UTF-8 텍스트.
- `provenance.json`: URL·확인일·SHA-256.

원문은 화성을 가형으로 분류하고 중형택시 기본 1.8km 4,800원, 이후 104m당 100원, 시간요금 25초당 100원을 제시합니다. 심야는 실제 운행시간 23:00~04:00 구간 요금의 30%, 시계외는 사업구역 경계 밖 운행요금의 20%입니다. 통행료는 별도입니다.

현재 계산은 화성 가형 기본·거리분만 지원합니다. 심야는 출발시각에 전체 거리분 요율을 맞추는 참고 가정이며 실제 시간대별 미터기 계산을 재현하지 않습니다. 저속 시간요금·시계외·통행료·호출료를 더하지 않으며, 2023-07-01 04:00 전에는 이 운임표로 과거 요금을 채우지 않습니다. OSRM 거리·시간은 같은 좌표의 자동차 도로 경로 추정이며 실시간 정체와 배차대기는 반영하지 않습니다.

OSRM API와 운영 정책: [API 문서](https://project-osrm.org/docs/v5.24.0/api/), [공개 서버 안내](https://map.project-osrm.org/about.html). 좌표는 도로 조회를 위해 공개 서버로 전달되며 애플리케이션은 별도 택시 호출·예약을 하지 않습니다.
