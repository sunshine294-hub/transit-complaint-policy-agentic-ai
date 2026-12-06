# ID를 연결한 만세구 자료 추출

2026-11-26에 기존 확보 원본을 다시 추렸습니다. 원본의 ID와 모든 시설 필드는 그대로 보존했습니다.

| 자료 | ID 연결 기준과 결과 | 파일 |
| --- | --- | --- |
| 신호등 도로대장 | `노선번호 + 구간번호`를 공식 도로대장 총괄과 결합했습니다. 같은 ID에 대응하는 모든 총괄 행의 시점·종점이 만세구 읍면동에 속하는 **746행·11개 구간**입니다. 공식적으로 확인한 과거 읍면동 명칭도 반영했습니다. | [신호등 구간 ID 연결본 CSV](signals/manse_gu_road_signal_by_official_historical_name_candidates.csv) · [구간별 원본 주소·연결 근거](signals/route_segment_official_historical_name_evidence.csv) · [설명](signals/README.md) |
| CCTV 시설관리 원장 | 원본 `법정읍면동리` 10자리 코드와 공식 분구 전후 대응표를 정확히 연결한 **2,405행**입니다. `관리번호`와 `CCTV관리번호`가 각각 2,405개로 고유합니다. | [법정구역 ID 기준 CSV](cctv/manse_gu_gis_cctv_20230814_by_legal_area_id.csv) · [GeoJSON](cctv/manse_gu_gis_cctv_20230814_by_legal_area_id.geojson) |
| CCTV ID·좌표 대조본 | 위 법정구역 코드와 기존 만세구 경계 판정이 모두 일치하는 **2,391행**입니다. 코드만 일치 14행과 경계만 일치 1행은 별도로 보존했습니다. | [ID·경계 일치 CSV](cctv/manse_gu_gis_cctv_20230814_id_and_boundary_agree.csv) · [GeoJSON](cctv/manse_gu_gis_cctv_20230814_id_and_boundary_agree.geojson) · [불일치 15행](cctv/cctv_id_vs_boundary_disagreements.csv) · [설명](cctv/README.md) |

## 신호등 연결 범위

신호등 원본 7,612행을 조인하면서 원본 행이 늘어나지 않도록 행 번호를 보존했습니다. 현행 읍면동명만 적용한 615행과, 공식 명칭 변경을 반영한 746행을 각각 저장했습니다. [화성시 공식 연혁](https://www.hscity.go.kr/www/intro/gnrlSttus/ctyhllHist.jsp)과 [국토교통부 토지이음 변경 안내](https://www.eum.go.kr/web/in/al/alBoardDet.jsp?bd_type=1&gbn=I&pageNo=64&seq=347)를 확인하여 우정면→우정읍, 향남면→향남읍, 남양동·신남동·북양동→남양읍의 대응을 적용했습니다. [변환표](signals/official_historical_name_crosswalk.csv)에 근거를 기록했습니다. 원본 주소의 오기는 임의로 고치지 않았습니다.

**746행은 만세구의 양 끝 지점을 연결하는 도로구간 ID 기준 선별본입니다.** 도로 선형과 좌표가 없으므로 중간 구간의 경계 이탈까지 확인한 시설 위치 확정본은 아닙니다. 같은 ID의 총괄 대안 중 일부만 만세구 양 끝에 해당하는 141행은 이 선별본에 넣지 않았습니다. 노선·구간 ID는 장비의 고유 관리번호와도 구분합니다.

## CCTV의 자료 시점과 코드 구분

이번에 관리번호를 보존하여 ID로 추린 CCTV 원장은 **2023년 8월 추출본**입니다. 설치목적에 생활방범·차량방범이 명시된 [2026-02-01 방범 CCTV 자료](../cctv/README.md)는 별도로 유지합니다. 최신 API의 `source_row_id`는 수집 행 식별자이며 시설 ID가 아니므로, 2023년 원장의 관리번호를 임의 결합하지 않았습니다. 또한 2023년 GIS의 `CTV001` 코드만으로 방범 목적을 확정하지 않았습니다.

과거 화성시 코드 `41590`만으로 필터링하면 현재 다른 구에 속하는 시설도 포함됩니다. 분구 전후 120개 법정구역 코드 대응을 적용했습니다. 원본의 행정읍면동과 법정읍면동리 필드가 서로 다른 소속을 가리키는 행도 있어, 이번 결과의 주 기준은 **10자리 법정읍면동리 코드**임을 명시합니다.

## 검증

[독립 검증 결과](independent_verification.json)에서 신호등 원본 필드·행 번호·노선/구간 ID와 CCTV 관리번호·원본 필드·법정구역 대응·경계 판정을 대조했습니다. 신호등 결합으로 인한 행 증가가 없고, CCTV 관리번호 중복이 없음을 확인했습니다.

프로젝트 루트에서 `python data/followup/safety_inventory_20261126/id_filter/verify_outputs.py`로 저장된 원본과 결과를 다시 대조할 수 있습니다. [신호등 추출 검증](signals/historical_name_validation.json) · [CCTV 추출 검증](cctv/validation.json) · [코드 대응 독립 검토](review/id_review.validation.json).
