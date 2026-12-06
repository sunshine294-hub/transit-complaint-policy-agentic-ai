# 신호등 시설대장·방범 CCTV 확보 결과

2026년 11월 26일 수집했습니다. 대상은 화성시 만세구이며, 수집일과 원자료 기준일을 구분합니다.

**ID 연결 후속 추출:** [만세구 ID 선별본](id_filter/README.md)에 신호등 도로구간 ID 연결본 746행과 CCTV 법정구역 ID 추출본 2,405행(ID·경계 일치 2,391행)을 추가했습니다. 신호등은 구간 양 끝 주소를 연결한 범위이며 시설별 좌표 확정본은 아닙니다. 관리번호가 있는 CCTV 원장은 2023년 8월 자료입니다.

## 바로 사용하는 자료

| 요청 자료 | 확보 결과 | 파일 |
| --- | --- | --- |
| 만세구 방범 CCTV | 경기데이터드림 공식 API에서 최신 자료 기준일인 **2026-02-01**을 선택했습니다. 만세구 경계 안 **5,455행**, 고유좌표 **2,502개**입니다. 생활방범 5,320행, 차량방범 135행입니다. | [CSV](cctv/manse_gu_security_cctv_20260201.csv) · [GeoJSON](cctv/manse_gu_security_cctv_20260201.geojson) · [좌표별 지도용 GeoJSON](cctv/manse_gu_security_cctv_20260201_coordinate_groups.geojson) · [출처·검증](cctv/README.md) |
| 좌표가 없는 만세구 주소의 방범 CCTV | 같은 기준일 원본 중 주소에 만세구가 명시되지만 좌표가 유효하지 않은 **271행**입니다. 위 공간 추출본에 포함하지 않았습니다. | [주소만 확인된 행](cctv/manse_gu_security_cctv_20260201_address_only_invalid_coordinates.csv) |
| 경기도 도로대장 신호등 | 공식 원본 **7,612행**을 확보했습니다. 종류·설치형식·설치일·노선·구간 정보가 있지만 좌표와 시군 구분이 없어 **화성시 또는 만세구의 확정 시설대장으로 사용할 수 없습니다.** | [경기도 원본 CSV, CP949](signals/gyeonggi_road_ledger_signals.source.csv) · [확보·접근 기록](signals/README.md) · [노선 연결 검토](review/README.md) |
| 화성시 신호등 시설대장 | **실제 시설 행 미확보입니다.** 공식 공간정보 ZIP에 신호등 관련 3개 테이블의 정의는 있지만 해당 CSV가 없습니다. 과거 신호등 API는 명세만 확인했고 실제 행 조회는 인증 오류로 끝났습니다. | [확인한 자료와 미확보 항목](signals/README.md) |

## CCTV의 범위와 해석

[경기데이터드림 CCTV 현황](https://data.gg.go.kr/portal/data/service/selectServicePage.do?infId=VIPK0N53968Q7DV5TT2312643570&infSeq=1)의 [공식 API](https://openapi.gg.go.kr/CCTV)를 관리기관명 `화성`으로 조회했습니다. 응답에서 공시한 25,407행을 26페이지로 모두 받았고, 원본의 기준일 2024-07-23과 2026-02-01을 분리했습니다. 최신 기준일의 화성시 전체 원본은 13,151행이며 그중 1,908행은 좌표가 유효하지 않습니다.

5,455행을 실제 카메라 5,455대나 설치장소 5,455곳으로 확정할 수는 없습니다. 공개 필드에는 고유 장비 ID가 없고 같은 속성의 행과 같은 좌표의 행이 반복됩니다. 원본 행을 보존하고, 지도를 위한 고유좌표 그룹을 별도로 만들었습니다. 2,502개 좌표도 현장 확인한 설치장소 수와 동일하다고 단정하지 않습니다. 2026-02-01 이후의 신설·이설·철거는 이 자료로 확인되지 않습니다.

GeoJSON은 WGS 84 경도·위도 순서입니다. 공간 추출에는 기존 [2026-10-01 만세구 경계](../../geography/manse_gu_boundary_2026-10-01.geojson)를 사용했습니다. 271행은 주소에 만세구가 직접 명시된 최소 확인분이며 만세구 전체 좌표 결측 규모는 확정할 수 없습니다. 좌표가 없는 행을 CCTV가 없는 지역으로 처리하지 않습니다.

## 검증과 재현

- [독립 검증 결과](independent_verification.json): API 26페이지의 SHA-256·공시 총건수, 기준일 분리, 만세구 경계 판정, CSV와 GeoJSON의 5,455개 원본 필드·좌표·행 식별자 대조를 통과했습니다.
- [검증 코드](verify_acquisition.py): 프로젝트 루트에서 `python data/followup/safety_inventory_20261126/verify_acquisition.py`로 네트워크 없이 다시 확인합니다.
- [CCTV 원본 수집 기록](cctv/gg_api_acquisition.json) · [CCTV 검증](cctv/validation.json) · [도로대장 검증](review/road_candidates.validation.json).
- [수집 계획과 담당 범위](acquisition_plan.md). 화성시 공간정보 ZIP의 CRC도 검사했습니다. 신호등 관련 테이블이 없는 사실은 완료 처리하지 않았습니다.

화성시 실제 신호등 시설대장 확보를 위해 [기관 자료요청 초안](signals/agency_request_draft.md)을 저장했습니다. 요청 대상 테이블·연결키·좌표·기준일·코드정의와 별도 보행신호 주기 항목을 명시했습니다. 외부 발송이나 접수는 하지 않았습니다.
