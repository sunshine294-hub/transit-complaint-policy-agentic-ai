# 만세구 경계와 인구

확보 및 확인일은 2026-11-24입니다.

| 파일 | 기준과 내용 | 출처 |
| --- | --- | --- |
| [만세구 읍면동](manse_gu_towns_2026-10-01.geojson) · [만세구 외곽](manse_gu_boundary_2026-10-01.geojson) | 2026-10-01 경계, EPSG:4326. SGIS 기반 경계 가공본에서 행정기관코드 앞 5자리가 `41591`인 10개 읍면동을 추렸으며, 이를 합쳐 구 경계를 만들었습니다. 읍면동 명칭은 만세구청 관할구역과 일치합니다. | [SGIS 원출처](https://sgis.mods.go.kr/) · [vuski/admdongkor 2026-10-01](https://github.com/vuski/admdongkor/tree/master/ver20261001) · [만세구청 관할구역](https://www.hscity.go.kr/manse/intro/msItOfficeGdcc.jsp) |
| [화성시 행정지도 JPG](hscity_manse_gu_administrative_map_2026-01.jpg) | 만세구 공식 참조 지도입니다. 원본과 SHA-256이 일치하고 4,949×4,795 픽셀로 열립니다. | [화성특례시 행정지도](https://www.hscity.go.kr/www/intro/gnrlSttus/hscityMapDown.jsp) |
| [화성 행정코드 변경 XLSX](mois_hwaseong_administrative_code_changes_2026-02-01.xlsx) | 2026-02-01 화성시 일반구 신설에 따른 코드 및 관할 변경 참고표입니다. | [행정표준코드관리시스템 코드변경안내](https://www.code.go.kr/bbsmng/dataBbsL.do) |
| [인구·세대 원본](hscity_population_and_households_2026-10.xlsx) · [만 1세 단위 원본](hscity_age_by_year_of_age_2026-10.xlsx) · [읍면동 결합용 CSV](manse_gu_town_registered_population_2026-10.csv) | 2026-10-31 기준 주민등록 내국인입니다. 만세구 읍면동 10곳의 주민등록인구 234,126명 및 65세 이상 44,029명을 확인했습니다. 65세 이상은 만 1세 단위 원본의 `만세구` 시트에서 65세부터 마지막 연령 구간까지 합산했습니다. | [화성특례시 인구현황](https://www.hscity.go.kr/www/popltnSttus/BD_selectPopltnSttusList.do) |
| [SGIS 전국 원본 ZIP](sgis_grid_statistics_and_boundaries_20250630.zip) · [만세구 1km 격자 CSV](manse_gu_sgis_population_grid_1km_2024.csv) · [만세구 1km 격자 GeoJSON](manse_gu_sgis_population_grid_1km_2024.geojson) | 2024년 인구주택총조사와 공식 격자 경계입니다. 원본 ZIP의 406개 항목 무결성을 검사했습니다. 만세구와 면적이 겹치는 597개 격자를 추렸으며, 460개는 중심이 구 안에 있고 533개는 총인구 값이 공개되어 있습니다. | [국가데이터처 SGIS 격자 통계 및 경계](https://www.data.go.kr/data/15141768/fileData.do) |
| [국토지리정보원 500m 총인구·고령인구](ngii_population_500m/README.md) | 2024년 10월 주민등록 기반 자료입니다. 기존 만세구 격자 2,137개 중 2,107개는 원본 격자 키와 형상이 일치하고, 1,108개는 65세 이상 인구 비율을 계산할 수 있습니다. | [국토지리정보원 통계지도 인구](https://www.data.go.kr/data/15059921/fileData.do) |
| [WorldPop 격자 추정 GeoTIFF](manse_gu_worldpop_modelled_population_age65_2025_3arcsec.tif) · [출처 및 검증 기록](manse_gu_worldpop_2025_provenance.json) | 2025년 WorldPop R2025A v1 추정치입니다. 밴드 1은 총인구, 밴드 2는 65세 이상 인구입니다. WGS 84 3각초 원본 격자에서 중심이 만세구 외곽 안에 드는 셀을 선택했고 유효 셀은 62,832개입니다. | [WorldPop 총인구](https://doi.org/10.5258/SOTON/WP00839) · [WorldPop 연령·성별](https://doi.org/10.5258/SOTON/WP00841) · [COG 배포본](https://data-geo.baobabtech.app/worldpop) |

## 결합 키와 공개 범위

- 2026-11-25 행정안전부 공개 양식에서 2026년 10월 만세구의 [법정구역별 1세 단위 주민등록인구 CSV](mois_manse_gu_legal_area_population_age_202610.csv)를 내려받았습니다. CP949, 310열, 구 합계 1행과 법정동·리 120행이며 10자리 법정구역 코드는 모두 고유합니다. 하위 120행을 합하면 총인구 234,126명, 65세 이상 44,029명으로 구 합계와 일치합니다. 연령 합은 전체 인구의 65~99세 및 100세 이상 열을 사용했습니다. 면적당 밀도를 계산하려면 같은 시점의 10자리 법정동·리 경계가 필요합니다. 이 자료의 SHA-256은 `4b75b65f3c35eeed66b83cea0c999acdefb0058fdcf838c74e3efb4d68335394`입니다. [행정안전부 법정동별 연령별 인구현황](https://jumin.mois.go.kr/agePpltStus.do)

- 읍면동 CSV의 `boundary_adm_cd2`와 읍면동 GeoJSON의 `adm_cd2`를 문자열로 결합하면 10곳이 일대일로 연결됩니다. SGIS 코드를 사용할 경우 `boundary_sgis_adm_cd`와 `adm_cd`가 대응합니다. 공식 지도 JPG는 공공누리 4유형입니다. GeoJSON의 원자료는 SGIS 공공누리 1유형이며, 중간 가공본은 vuski/admdongkor의 CC BY 4.0입니다. [경계 데이터의 출처 표기 조건](https://github.com/vuski/admdongkor/blob/master/LICENSE-DATA)
- 1km CSV와 GeoJSON은 `grid_id`로 결합합니다. 원본 격자 좌표계 EPSG:5179에서 만세구와 겹치는 면적 비율을 `overlap_share`에 기록했습니다. 제공된 인구값의 범위는 격자 전체이므로 경계에 걸친 격자의 인구는 만세구 안에만 해당하는 값으로 해석할 수 없습니다. GeoJSON의 좌표는 EPSG:4326입니다.
- SGIS 격자 총인구는 원본 코드 `to_in_001`이며 외국인을 포함하는 인구주택총조사 집계입니다. 읍면동 CSV는 주민등록 내국인 집계로 기준과 모집단이 다릅니다. 공란은 미제공 값입니다. 65세 이상 단일 지표 `in_grp_008`은 해당 공개 ZIP에서 확인되지 않아 `population_age_65_plus`를 공란으로 두었습니다. 공개된 65세 이상 연령대별 8개 항목(`in_age_014`–`in_age_021`)을 기록하고, 8개 값이 모두 공개된 15개 셀에만 `population_age_65_plus_sum_of_published_brackets`을 계산했습니다. 원자료의 비밀보호 처리가 적용된 값입니다. 결측 연령을 0으로 치환하면 고령인구가 과소 계산될 수 있습니다.
- WorldPop 추정 격자는 중앙에서 약 74m × 92m이며 국내 100m·500m 국가지점번호 격자와 좌표계와 격자 경계가 다릅니다. 원본 65–69세부터 90세 이상까지의 남녀 12개 밴드를 합산했고 원본 셀 위치를 유지했습니다. 결측 표시는 `-9999`입니다. 해당 격자를 합산하면 총인구 약 228,704명, 65세 이상 약 24,856명입니다. 시점과 모집단이 다른 2026년 10월 공식 주민등록 65세 이상 44,029명과 차이가 크므로 공간 분포의 민감도 확인에만 쓰고 주민 노출 인원의 본 추정에는 공식 인구를 우선합니다. WorldPop 자료와 추출본은 CC BY 4.0으로 출처를 표기합니다. [WorldPop 라이선스 및 인용 안내](https://hub.worldpop.org/geodata/summary?id=105039)
- 동일한 경계와 2025년을 WorldPop 공식 API에 조회해 총인구 228,697.91명과 65세 이상 24,844.72명을 확인했습니다. 로컬 래스터와 각각 약 6명, 11명 차이이며 출처 추정과 공식 주민등록 통계의 차이와는 규모가 다릅니다. [WorldPop API](https://api.worldpop.org/v3/documentation)

## 추가로 필요한 자료

[2024년 SGIS 500m 65세 이상 인구 확인](sgis_65plus_500m/README.md)에 기존 `다바·다사` 신청 ZIP의 항목 검증, SGIS 공식 제공 범위, 별도 문의 문안을 정리했습니다.

SGIS 2024년 500m 총인구와 모집단이 같은 65세 이상 인구는 미확보입니다. SGIS 대화형 통계지도의 100m·500m는 총값만 제공합니다. 500m 고령인구 비율은 2024년 10월 국토지리정보원 총인구·고령인구 쌍을 사용해 계산합니다. [국토지리정보원 결합 자료](ngii_population_500m/README.md) · [SGIS 대화형 통계지도](https://sgis.mods.go.kr/view/map/interactiveMap)

## 2024년 10월 주민등록 고령인구

행정안전부 주민등록 인구통계에서 2024년 10월 분구 전 화성시의 1세별 인구를 받았습니다. 법정동·리 원본은 시 합계 1행과 하위 194행이고, 행정동 원본은 시 합계를 포함해 32행입니다. 두 원본은 310열 CP949 CSV입니다. 시 합계의 총인구 965,040명과 65세 이상 104,167명은 두 원본에서 일치합니다. 법정구역 하위 행을 합하면 총인구는 965,034명, 65세 이상은 104,167명입니다. [법정동·리 원본](mois_hwaseong_legal_area_population_age_202410.source.csv) · [행정동 원본](mois_hwaseong_admin_town_population_age_202410.source.csv) · [행정안전부 법정동 조회](https://jumin.mois.go.kr/agePpltStus.do) · [행정동 조회](https://jumin.mois.go.kr/ageStatMonth.do)

2026년 분구 코드 변경표와 현재 만세구 주민등록 원본을 대조하여 120곳을 2024년 당시 코드에 연결했습니다. 서신면 사곶리는 2025년 5월 13일 정정 전 이름인 사곳리로 조회되므로 `4159035028` → `4159035033` → `4159133032`를 적용했습니다. 현재 관할에 대응하는 10개 읍면동의 2024년 10월 총인구 합계는 **236,826명**입니다. 65세 이상 **38,084명**은 읍면동 원본과 120개 법정동·리 합계에서 모두 일치합니다. 법정동·리 총인구의 합은 236,824명으로, 남양읍의 2명 차이를 두 원본 그대로 보존했습니다. [법정동·리별 120행](manse_gu_mois_legal_area_age65_202410.csv) · [읍면동별 10행](manse_gu_mois_town_age65_202410.csv) · [2025년 사곶리 명칭 정정](https://mois.go.kr/frt/bbs/type001/commonSelectBoardArticle.do?bbsId=BBSMSTR_000000000052&nttId=117627) · [2026년 코드 변경표](mois_hwaseong_administrative_code_changes_2026-02-01.xlsx)

이 통계는 기준월을 맞춘 행정구역별 보완 자료입니다. 500m와 1km의 주민등록 기반 격자값은 별도 사용합니다. `python data/geography/build_202410_manse_resident_population.py`로 원본 구조, 코드 대응, 연령 합계와 해시를 검증하고 두 CSV를 다시 생성할 수 있습니다. [국토통계지도 1km 확보 결과](ngii_population_500m/README.md#같은-기준월의-상위-1km-격자)
