# 만세구 경유 157개 노선 전체 선형

2026-11-27 GBIS 공식 모바일 지도에서 사용하는 `busRouteLine` API로 **157개 노선, 150,984개 꼭짓점**을 확보했습니다. 이전 2026-09-23 보관본 11개 노선을 대체하며 추가 확보 범위는 146개입니다. H404, 마을버스, 관외 관할 및 공항버스 8822·8835가 포함됩니다.

## 범위와 출처

대상은 [2026-11-25 전체 경유 목록](../manse_route_registry_20261125/README.md)의 GBIS ID 157개입니다. 2026-10-01 만세구 읍면동 경계 안 정류소와 연결된 노선 목록이며, 이번 작업에서 경기도 전체 목록을 다시 열거한 것은 아닙니다. 선형은 구 밖으로 이어지는 기종점 구간까지 API가 반환한 전체 좌표입니다. 예정 노선 형상이며 실제 차량의 GPS 궤적을 뜻하지 않습니다.

공식 조회: [H404 선형 응답](https://m.gbis.go.kr/api/busRouteLine?routeId=233000378), [GBIS 노선 지도](https://m.gbis.go.kr/busRouteLine/233000378). 서버 queryTime 범위는 2026-11-27 15:29:01~15:31:14입니다. 이 시각은 조회 시각이며 선형 자체의 개정일을 뜻하지 않습니다. 노선명·기종점 이름은 11월 25일 등록 목록을 사용합니다.

## 파일

- `raw/{route_id}.json`: 157개 원응답, 요청 URL, HTTP 상태, UTC 수집시각과 서버 queryTime 보관.
- [route_shapes.json](route_shapes.json): 순번대로 정렬한 전체 좌표, 원래 lineSeq, 조회시각, URL 및 출처 해시.
- [route_shapes.geojson](route_shapes.geojson): GIS에서 열 수 있는 WGS84 LineString 157개.
- [route_shape_coverage.csv](route_shape_coverage.csv): 노선별 점 수·순번 범위·순번 공백·최대 인접점 거리·원응답 SHA-256.
- [verification.json](verification.json): 157/157 및 누락 0, 총점 수, 기준 목록 해시.
- `verify_shapes.py`, `independent_verification.json`, `stop_shape_distances.csv`: 별도 구현으로 원응답/내보내기 일치 및 정류소 거리 감사.

공식 응답의 lineSeq에는 합계 18,090개의 번호 공백이 있습니다. 좌표를 임의 보간하지 않고 반환된 점만 순서대로 보존했습니다. 5개 노선(123, 8155(급행), 8156(급행), 8822, 8835)에 1km를 넘는 인접 꼭짓점 구간이 있고 최대 약 2.08km입니다. 공식 응답 자체의 간격이며 추가 도로 경로를 추정해 채우지 않았습니다. 따라서 도로 차선 수준의 정밀도나 정류소별 현행 정합성을 보장하는 자료로 해석하지 않습니다.

## 재현 및 지도 반영

프로젝트 루트에서 실행합니다. `--fetch`는 보관된 성공 응답을 재사용하고 빠진 노선만 요청합니다. 인수 없이 실행하면 네트워크 없이 보관 원응답에서 재생성합니다.

```powershell
python -B data/followup/service/manse_route_shapes_20261127/collect_shapes.py --fetch
python -B vulnerability_map/build_route_shapes.py
python -B vulnerability_map/town3d/build_route_catalog.py
python -B data/followup/service/manse_route_shapes_20261127/verify_shapes.py
```

2D 지도는 `vulnerability_map/output/route_shapes.json`을, 3D 지도는 `vulnerability_map/town3d/output/routes.js`를 사용합니다. 3D 카탈로그의 157개 모두 `basis=gbis_route_line`이며 정류소 순서 직선이나 일부 관측 경로로 대체하지 않습니다. 기존 11개 원본과 등록 정류소 자료는 그대로 보관합니다.
