# 경기데이터드림 BMS 공개 OpenAPI 수집 (2026-12-02)

공공데이터포털 키는 보안등·횡단보도·특일·의료기관 API에 `SERVICE_KEY_IS_NOT_REGISTERED_ERROR`(403)를 돌려줍니다(활용신청 안 됨). 대신 이미 발급된 경기데이터드림 키(`.env GG_DATA_DREAM_API_KEY`)로 받을 수 있는 경기도 버스운송관리시스템(BMS) 공개 자료를 찾았습니다. 서비스명은 data.gg.go.kr 데이터셋 화면의 OpenAPI 탭에서 확인했습니다.

| 서비스 | 데이터셋 | 결과 | 쓸모 |
|---|---|---|---|
| `TBBMSROUTESTATIONM` | 경기도_BMS 노선 경유정류소 정보 | 경기도 전체 482,779행 → 만세구 157개 노선 중 **63개 노선** 11,740행(2022~2023 등록) | 정류장별 **확정거리**(DCSN_DSTN, 정산 거리) |
| `TBBMSPAYMENTRULEM` | 경기도_BMS 운임기준 자료 | 17행, 적용기간이 모두 2019년 이전 | 현행 요금 근거로 쓰지 않음 |
| `TBBMSTCRESTDAYM` | 경기도_BMS 휴일관리 | 5,844행, 2004~2019년만 있음 | 2026~2027 운행 달력으로 쓰지 못함 |

공개 API는 ROUTE_ID 같은 필터 인자를 무시해 전체를 1,000행씩 받았습니다(483회 호출, 168초). 노선 인가정보·카드 기준 노선·일자별 운행 자료(`TBBMSROUTEM`·`TBBMSROUTEDWM`·`TBBMSROUTESERVICEINFOM`)는 공개본에 노선 ID·이름만 있어 요금방식이나 결행 판정에 쓸 수 없었습니다.

## 과금거리: 노선 형상 거리로 통일 (2026-12-02)

BMS 정산거리는 2022~2023 등록본이고 63개 노선만 있으며, 현재와 정류장 순서가 완전히 같은 노선은 1개뿐입니다. 그래서 정산거리를 직접 쓰지 않고 **검증 기준**으로만 씁니다. 경로 요금은 모든 노선에서 공식 노선 형상(GBIS 노선 경로, `vulnerability_map/output/route_shapes.json`, 2026-11-27)을 따라 잰 거리 하나로 계산합니다(`dashboard/service/route-distance.cjs`).

정류장 순서가 BMS와 현재에서 같은 구간으로 비교한 결과입니다([비교](distance_method_comparison.json) ← [compare_distance_methods.cjs](compare_distance_methods.cjs), [최종 검증](route_distance_validation.json) ← `dashboard/service/verify-route-distance.cjs`).

| 구간 길이(평균) | 정류장 좌표 직선 연결 / 정산거리 | 노선 형상 거리 오차(중앙·90%) | 5km 요금 구간이 정산거리와 달라진 구간 |
|---|---|---|---|
| 5정류장(2.5km) | 0.946배 | 0.48% · 1.75% | 좌표 0/1,240 · 형상 0/1,240 |
| 15정류장(7.4km) | 0.934배 | 0.36% · 1.17% | 좌표 24/621 · 형상 2/621 |
| 30정류장(14.2km) | 0.923배 | 0.37% · 1.08% | 좌표 49/250 · 형상 2/250 |

- 좌표 직선 연결은 실제보다 평균 7% 짧아 30정류장 구간의 20%에서 추가요금 단계가 틀립니다. 노선 형상 거리는 1% 안팎입니다.
- 정류장을 형상에 붙일 때 왕복 노선에서 반대 방향 경로에 붙지 않도록, 정류장 순서 전체를 동적계획법으로 맞춥니다. 157개 노선 12,650개 정류장 중 7개(공항 8822·8835 형상 공백 등)만 투영되지 않아 앞뒤 정류장 사이를 비율로 채웁니다.
- 요금 결과의 `distanceBasis`는 `route_shape`(또는 보간 구간이 끼면 `route_shape_interpolated`)이고, 정산거리 자체는 아니므로 `distanceVerified:false`와 "5km 구간 경계에서 100원 차이 가능" 조건을 붙입니다.

재실행: `node data/transit/gg_bms_20261202/collect.cjs` → `node --no-warnings data/transit/gg_bms_20261202/build_fare_distance.cjs` → `node --no-warnings data/transit/gg_bms_20261202/compare_distance_methods.cjs` → `node --no-warnings dashboard/service/verify-route-distance.cjs`
