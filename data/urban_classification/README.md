# 만세구 도시화 분포 참고자료

`manse_gu_jrc_ghs_smod_2025_1km.tif`는 유럽연합 공동연구센터(JRC)의 2025년 GHS-SMOD R2023A v2.0 격자에서 만세구 주변을 추출한 자료입니다. 이 모델은 인구와 위성영상 기반 건축면적 추정치를 통해 정주 유형을 분류합니다. 만세구의 400m·500m 정류장 접근 분석에 도시화 분포를 겹쳐 보는 보조 자료로 사용합니다. 법정 용도지역 경계와 전주·완주 연구에서 사용한 도심 구분은 별도 자료와 정의로 확인해야 합니다. [JRC 자료 설명](https://human-settlement.emergency.copernicus.eu/ghs_smod2023.php) · [원본 GeoTIFF](https://jrc-ghsl.s3.eu-central-1.amazonaws.com/ghs-smod/r2023a/54009/1000m/2025/GHS_SMOD_E2025_GLOBE_R2023A_54009_1000_V2_0.tif)

## 추출과 검증

- 만세구 경계 `../geography/manse_gu_boundary_2026-10-01.geojson`을 원본 ESRI:54009로 투영하고, 경계에서 1.5km 확장한 형상의 외접 직사각형을 원본 셀 경계에 맞춰 추출했습니다. 원본 행 4,513, 열 29,055에서 시작하는 36행×52열입니다. 재표본화나 클래스 값 변경은 없습니다.
- GeoTIFF는 ESRI:54009, 1,000m×1,000m, 1밴드, NoData −200입니다. 전체 추출 파일을 다시 열어 좌표변환과 셀 값이 원본 창과 일치하는 것을 확인했습니다. 만세구 경계 안을 중심으로 하는 475셀의 클래스는 11(극저밀도 농촌) 24셀, 12(저밀도 농촌) 109셀, 21(교외·도시주변) 229셀, 22(준밀집 도시군) 5셀, 23(밀집 도시군) 52셀, 30(도시 중심) 56셀입니다. [JRC 분류 체계](https://human-settlement.emergency.copernicus.eu/ghs_smod2023.php)
- 원본 SHA-256 `b6110ef23000d586c356a14aae0cb0d5a63f4443dd7ffd6e3aa8e4c9fc1ea679`, 추출본 SHA-256 `c3ae0e489e20b28623ad0ba8e58f474174c7e37250db7dafbcdbe8ef42529a42`입니다. [만세구 주변 추출본](manse_gu_jrc_ghs_smod_2025_1km.tif)

## 국내 경계 조회 결과

- 브이월드의 국토계획 도시지역경계(UQ101) 공식 목록을 확인했습니다. 파일 다운로드는 로그인 안내가 나옵니다. [브이월드 도시지역경계](https://www.vworld.kr/dtmk/dtmk_ntads_s002.do?dsId=30301&svcCde=MK)
- 토지이음의 2026-11-11 전국 용도지역 SHP는 목록에 965.46MB로 표시됩니다. 이 환경에서 파일 안내 요청을 했을 때 HTTP 403 응답을 받았습니다. [토지이음 용도지역정보](https://www.eum.go.kr/web/op/sv/svItemDet.jsp?currentPageNo=1&dataCd=004&dataTypeCd=SHP&selectType=subject)
- SGIS 2024 도시화지역 격자 경계는 공식 자료제공 목록에 있습니다. 공식 경계 API에는 액세스 토큰이 필요합니다. [SGIS 경계 목록](https://sgis.mods.go.kr/view/pss/openDataIntrcn) · [SGIS 도시화 API](https://sgis.mods.go.kr/developer/html/newOpenApi/api/dataApi/urban.html)
