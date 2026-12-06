# 화성시·만세구 방범 CCTV 공개 원본 확보

2026년 11월 26일 경기데이터드림의 공식 `CCTV` API에서 관리기관명 `화성` 필터로 **26페이지, 25,407행**을 받았습니다. 페이지별 총건수·반환행수와 원본 SHA-256을 확인했습니다. 설치목적 필드에 **생활방범·차량방범**이 명시된 자료입니다. 기존 교통관제 ITS 목록과 별개입니다.

- [공식 카탈로그](https://data.gg.go.kr/portal/data/service/selectServicePage.do?infId=VIPK0N53968Q7DV5TT2312643570&infSeq=1) · [공식 API](https://openapi.gg.go.kr/CCTV) · [공공데이터포털 연계 설명](https://www.data.go.kr/data/74100/linkedData.do)
- [26페이지 원본](gg_api_pages/) · [수집 요청조건·페이지별 해시](gg_api_acquisition.json) · [검증 결과](validation.json)

API 응답에는 자료기준일 `20240723` 12,256행과 `20260201` 13,151행이 함께 들어 있습니다. 아래 분석용 파일에는 더 최근의 **2026년 2월 1일 기준**만 사용했습니다. 두 기준일의 행을 합산하지 않았으며, 자료기준일 이후 신규설치·철거·이설을 확인한 자료는 아닙니다.

| 파일 | 내용 |
| --- | --- |
| [화성시 CSV](hwaseong_cctv_20260201.csv) | 13,151행. 생활방범 12,784행, 차량방범 367행. 원본 모든 필드와 원본 페이지·행 위치를 보존했습니다. |
| [만세구 CSV](manse_gu_security_cctv_20260201.csv) · [GeoJSON](manse_gu_security_cctv_20260201.geojson) | 유효 좌표가 만세구 경계 안에 있는 5,455행. 생활방범 5,320행, 차량방범 135행입니다. |
| [만세구 좌표별 집계 CSV](manse_gu_security_cctv_20260201_coordinate_groups.csv) · [GeoJSON](manse_gu_security_cctv_20260201_coordinate_groups.geojson) | 2,502개의 고유 위경도 쌍. 겹치는 원본 행을 삭제하지 않고 좌표별 행수·공개 카메라대수 합·원본 행 참조를 제공합니다. |
| [화성시 좌표 결측·이상 CSV](hwaseong_cctv_20260201_invalid_coordinates.csv) | 최신 기준일 1,908행. 원본 화성시 CSV에는 보존하고 경계 추출에서는 제외했습니다. |
| [만세구 주소만 확인되는 좌표 결측·이상 CSV](manse_gu_security_cctv_20260201_address_only_invalid_coordinates.csv) | 위 1,908행 중 주소에 `만세구`가 포함된 271행. 지도 위치를 임의 추정하지 않았습니다. |
| [바이오단지종점 반경 500m 원본 행](bio_valley_security_cctv_within_500m.csv) · [요약](bio_valley_security_cctv_500m_summary.json) | 정류장 `60022`: 56행·고유좌표 13쌍, `60023`: 59행·고유좌표 14쌍. 두 반경의 행은 겹치므로 합산하지 않습니다. 모두 생활방범 목적입니다. |

**행수와 실제 CCTV 대수·설치 개소는 구분해야 합니다.** 원본에는 시설·장비 고유관리번호가 없고 같은 내용의 행이 반복됩니다. 서로 다른 카메라가 같은 주소·좌표·규격으로 기재됐는지, 중복 등록인지 확인되지 않았습니다. 최신 화성시 원본 13,151행의 `CAMERA_CNT` 합도 13,151이지만 검증된 실제 장비 총수라고 단정하지 않습니다. 2,502개 좌표 쌍 또한 확인된 설치 개소 수가 아닙니다. API가 보고한 전체 행을 페이지별로 받았다는 의미의 완전성과, 현실의 모든 시설이 포함됐다는 의미는 다릅니다.

위경도는 WGS 84이며 GeoJSON은 경도·위도 순서입니다. [2026-10-01 만세구 경계](../../../geography/manse_gu_boundary_2026-10-01.geojson)에 `covers` 조건을 적용했습니다. 정류장 반경은 EPSG:5179에서 계산한 직선거리이며 보행거리나 실제 촬영범위가 아닙니다. 좌표가 없고 주소에 만세구가 직접 명시된 최소 확인분이 271행입니다. 과거 읍면동 주소만 있는 결측 행도 있을 수 있어 만세구 전체 좌표 결측 규모는 확정할 수 없습니다. 지도에서 찾지 못한 곳을 CCTV 미설치로 판단할 수 없습니다.

## 보존한 원본 필드

`DATA_STD_DE` 자료기준일, `MANAGE_INST_NM` 관리기관, `INSTL_PUPRS_DIV_NM` 설치목적, `CAMERA_CNT` 카메라대수, `CAMERA_PIXEL_CNT` 카메라화소수, `POTOGRF_DIRECTN_INFO` 촬영방면, `CUSTODY_DAY_CNT` 보관일수, `INSTL_YM` 설치연월, `MANAGE_INST_TELNO` 관리기관전화, `REFINE_LOTNO_ADDR` 지번주소, `REFINE_ROADNM_ADDR` 도로명주소, `REFINE_WGS84_LOGT` 경도, `REFINE_WGS84_LAT` 위도. 추출 CSV에는 `source_page`, `source_row_in_page`, `source_row_id`를 덧붙여 원본 응답과 대응시켰습니다.

## 과거 시설관리 대장 및 다른 다운로드 경로

[화성시 공간정보시스템 공식 공개 ZIP](https://www.data.go.kr/data/15118266/fileData.do)에 있는 `RDL_CCTV_PS_202308141427.csv`도 원본 그대로 [CSV](hwaseong_gis_cctv_20230814.source.csv)에 보존했습니다. 화성시 4,586행, 경계 내 2,392행이며 관리번호·CCTV관리번호·개소명·좌표·카메라 수가 포함됩니다. [만세구 과거 대장 CSV](manse_gu_gis_cctv_20230814.csv)도 저장했습니다. 다만 원본 `CTV001` 분류코드 의미가 확인되지 않아 이 과거 대장을 방범목적이라고 단정하지 않고 보조자료로 분리했습니다. ZIP의 날짜는 파일명·공개 설명 기준이며 시설별 최신 갱신일은 아닙니다.

[화성 데이터로 DAT0000037](https://data.hscity.go.kr/external/dataList/dataDtlView.do?dataCd=DAT0000037)의 다운로드 POST도 실제 JSON 31,014,747바이트를 반환했습니다. [응답 원본](hscity_download.source)은 50,000행의 다개월 이력이고 사이트는 상위 5만건 다운로드 제한을 안내합니다. 최신 전체원장으로 사용할 수 없어 위 주자료에 섞지 않았습니다. 요청은 `/external/dataList/getExFileDataDownload.do`, JSON의 `dataCd=DAT0000037`, `strgTbl=B_002_API_TO_PG_XML_GIS_POINT_055_GG_CCTV_P`, `dataNm=CCTV 현황(개방표준)`, `datePickerDate=2026-10-25`입니다. 응답의 자료 기준일은 이 요청날짜와 다르므로 기준일별 검증이 필요합니다.

[전국 CCTV 표준 제공처](https://file.localdata.go.kr/file/cctv_info/info)는 HTTP 403이었으며 원본을 확보하지 못했습니다. `catalog_*.source.html`, `local_catalog.source`, `gg_sheet.source`는 접근 확인용 응답으로 분석 데이터가 아닙니다. 키 없는 경기 API는 5행만 반환했으므로 최종 수집은 프로젝트 `.env`에 이미 있던 인증키를 비공개로 사용했습니다. 키와 인증키 포함 URL은 원본·로그·문서에 저장하지 않았습니다.

## 재현

프로젝트 루트에서 실행합니다. 수집에는 `requests`, 공간 추출에는 `shapely`·`pyproj`가 필요합니다. 프로젝트 API 키 설정은 `GG_DATA_DREAM_API_KEY`입니다.

```powershell
python data/followup/safety_inventory_20261126/cctv/collect_cctv.py --download
python data/followup/safety_inventory_20261126/cctv/build_cctv.py
```

두 번째 명령은 저장된 원본 26페이지의 SHA-256, 페이지 총건수·행수, 필드 일치, 관리기관 필터를 검증하고 기준일 분리·경계 추출·직선거리 집계를 다시 수행합니다. 외부 문의나 자료 신청을 전송하지 않았습니다.
