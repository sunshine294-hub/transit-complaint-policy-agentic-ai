# CCTV 원장의 법정구역 ID 기준 만세구 추출

화성시 GIS 원장의 **`법정읍면동리` 10자리 코드**를 행정안전부 분구 전후 코드 대응표와 대조하여 만세구 해당 행을 추렸습니다. 원본 `관리번호`와 `CCTV관리번호`를 포함한 모든 필드를 보존했습니다. 원장은 2023년 8월 공개 추출본이며, 현행 시설 전수조사 결과는 아닙니다.

| 바로 사용할 파일 | 검증 결과 |
| --- | --- |
| [법정리 ID와 경계 판정이 모두 일치하는 CSV](manse_gu_gis_cctv_20230814_id_and_boundary_agree.csv) · [GeoJSON](manse_gu_gis_cctv_20230814_id_and_boundary_agree.geojson) | 2,391행. 원본 법정리 코드상 만세구에 해당하고 좌표도 기존 만세구 경계 안입니다. |
| [법정리 ID 기준 전체 CSV](manse_gu_gis_cctv_20230814_by_legal_area_id.csv) · [GeoJSON](manse_gu_gis_cctv_20230814_by_legal_area_id.geojson) | 2,405행. 원본 관리번호와 CCTV관리번호가 각각 2,405개로 고유합니다. 경계 밖 14행도 코드 판정대로 보존했습니다. |
| [ID·경계 판정 불일치 검토 CSV](cctv_id_vs_boundary_disagreements.csv) | 15행: ID만 일치 14행, 경계만 일치 1행. 좌표나 소속 코드를 임의 수정하지 않았습니다. |
| [읍면동별 집계](manse_gu_gis_cctv_by_town.csv) | 법정리 코드로 연결한 만세구 10개 읍면동별 행수·고유 관리번호 수입니다. |

원본 화성시 CCTV 4,586행 중 기존 좌표 경계 추출은 2,392행이었습니다. 이번 법정리 ID 추출은 2,405행이며, 두 방법에서 모두 포함되는 행은 2,391행입니다. `id_filter_match`가 코드 판정, `spatial_boundary_match`가 경계 판정입니다. 시설 개소와 카메라 대수는 다른 단위입니다.

## 코드 근거와 원본 보존

- [120개 법정리 ID 대응표](manse_legal_area_id_crosswalk.csv)는 프로젝트의 [2024–2026 법정구역 대응 자료](../../../../geography/manse_gu_mois_legal_area_age65_202410.csv)를 보존한 것입니다. 실행 시 [행정안전부 공식 변경표 XLSX](../../../../geography/mois_hwaseong_administrative_code_changes_2026-02-01.xlsx)에서 대응표를 다시 구성하여 120행을 대조합니다. 2025년 사곳리→사곶리 명칭·코드 정정은 기존 프로젝트의 검증된 보정 규칙을 적용했습니다.
- [10개 행정읍면동 ID 대응표](manse_administrative_town_id_crosswalk.csv)에는 공식 변경표의 원본 행 번호를 기록했습니다. 주 추출 필드는 행정읍면동이 아닌 **법정읍면동리**입니다.
- [원본 전체와 판정 필드 CSV](hwaseong_gis_cctv_20230814_with_id_filter.csv)는 제외된 행도 포함합니다. `gis_source_row_number`로 [원본 CCTV CSV](../../cctv/hwaseong_gis_cctv_20230814.source.csv)의 행과 대조할 수 있습니다.
- 원본 출처는 [화성시 공간정보시스템 데이터](https://www.data.go.kr/data/15118266/fileData.do) 및 [공식 ZIP 다운로드](https://www.data.go.kr/cmm/cmm/fileDownload.do?atchFileId=FILE_000000003144492&fileDetailSn=1)이며, ZIP 내부 `RDL_CCTV_PS_202308141427.csv`를 사용했습니다.

원본에는 서로 다른 코드 필드의 모순도 있습니다. [법정리 ID와 행정읍면동 ID의 만세구 포함 판정 불일치](cctv_legal_id_vs_administrative_id_conflicts.csv)는 249행이며, 우정읍 242행의 원본 행정코드는 `41590356`, 팔탄면 7행의 원본 행정코드는 `41590253`입니다. [법정읍면동 8자리와 법정리 코드 앞 8자리의 불일치](cctv_legal_town_vs_ri_id_conflicts.csv)는 265행입니다. 이를 임의 정정하거나 최신 소속 확정의 근거로 사용하지 않았습니다.

원본 `CCTV구분=CTV001`의 의미가 확인되지 않아 이 GIS 원장을 방범 목적이라고 단정하지 않습니다. 설치목적에 생활방범·차량방범이 명시된 [2026-02-01 경기 API 자료](../../cctv/README.md)는 별도로 유지합니다. 그 API의 `source_row_id`는 수집 페이지·행 위치 식별자이며 장비 고유 ID가 아닙니다. 같은 좌표나 최근접 좌표만으로 GIS 관리번호를 최신 API 행에 확정 결합하지 않았습니다.

프로젝트 루트에서 다음 명령으로 재현합니다. [검증 JSON](validation.json)에 원본·대응표·경계·산출물 해시와 고유번호·대조 결과가 있습니다.

```powershell
python data/followup/safety_inventory_20261126/id_filter/cctv/build_id_filter.py
```
