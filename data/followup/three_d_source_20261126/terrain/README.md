# 만세구 표고 자료

2026-11-26에 만세구 행정경계와 바이오단지종점을 덮는 공개 표고 자료를 내려받았습니다. 만세구 경계에 1km 완충 구역을 더한 뒤 이를 포함하는 사각형을 원본 픽셀 격자에 맞춰 잘랐습니다. [만세구 경계](../../../geography/manse_gu_boundary_2026-10-01.geojson) · [GBIS 현장조사 후보 좌표](../../field/priority_field_visit_20261128.md)

## 만세구 전체 5m 격자 DEM 생성 결과

화성시 전체 2024년 연속수치지형도에서 만세구와 주변 1km의 등고선 9,082개·표고점 48,935개를 추출해 [전역 5m DEM](manse_dem_5m/README.md)을 생성했습니다. EPSG:5186이며 구 내부 18,759,810셀이 모두 유효합니다. 선형 보간 18,717,818셀과 최근접 원천 높이로 외삽한 해안 41,992셀(0.224%)을 [지원 마스크](manse_dem_5m/manse_gu_dem_5m_support.tif)에 구분했습니다. [완성 GeoTIFF](manse_dem_5m/manse_gu_contour_spot_dem_5m.tif) · [미리보기](manse_dem_5m/dem_preview.png) · [검증 JSON](manse_dem_5m/validation.json)

같은 수치지형도의 표고점을 일부 제외한 검증에서 선형 MAE 1.2682m, RMSE 1.7757m입니다. 5m는 출력 셀 간격이며 현장 측량 대비 높이 정확도는 별도 검증이 필요합니다. 기존 2025년 바이오단지 네 도엽은 이 전역 생성에 혼합하지 않았습니다.

## GEDTM30 v1.2

- [만세구와 1km 완충 범위 GeoTIFF](manse_gu_gedtm30_source_window.tif)는 OpenTopography의 전 세계 GeoTIFF에서 필요한 픽셀만 그대로 내려받은 결과입니다. 가로 1,757 × 세로 1,079 픽셀, WGS 84(EPSG:4326), 표고 EGM2008 기준 미터입니다. GeoTIFF를 다시 열어 만세구 경계 내 616,477개 셀 모두 유효하며 NoData가 없음을 확인했습니다. [검증 JSON](gedtm_verification.json)
- 건물과 수목의 영향을 줄이도록 여러 위성 표고 자료와 지면 관측점을 결합한 수치지형모형입니다. 바이오단지종점 정류장 `60022`, `60023`의 모델 셀 표고는 각각 3.2m이며 해당 지점에서 1픽셀은 약 24.67m × 30.83m입니다. 이 자료는 3D 지형과 넓은 범위의 경사 확인에 쓸 수 있습니다. 정류장 사이의 보행 경사와 연석·승강장 단차 확인에는 현장 자료가 필요합니다. [OpenTopography 자료 설명](https://portal.opentopography.org/datasetMetadata?otCollectionID=OT.082025.4326.1)
- Yu-Feng Ho, Tomislav Hengl, OpenGeoHub. Global Ensemble Digital Terrain Model 30m (GEDTM30), v1.2. 만세구 구간을 자른 파생 파일입니다. [자료 버전](https://zenodo.org/records/18887460) · [OpenTopography 배포 DOI](https://doi.org/10.5069/G9BV7DT1) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)

## Copernicus GLO-30

- 원본 GeoTIFF는 [N37 E126](Copernicus_DSM_COG_10_N37_00_E126_00_DEM.tif), [N37 E127](Copernicus_DSM_COG_10_N37_00_E127_00_DEM.tif)입니다. 만세구 경계 동쪽 끝이 동경 127°를 넘어서 두 타일이 필요합니다. 도엽은 [공식 공개 저장소](https://registry.opendata.aws/copernicus-dem/)의 2021 공개판에서 받았습니다.
- [만세구와 1km 완충 범위 GeoTIFF](manse_gu_copernicus_1km.tif)는 원본 격자에 맞춰 병합한 결과입니다. [검증 JSON](copernicus_verification.json)에 해상도, 픽셀 수, NoData 및 GBIS 종점 좌표의 표고 샘플, 원본 다운로드 주소와 SHA-256을 기록했습니다.
- 표고는 EGM2008 기준 미터입니다. 건물 지붕과 수목이 포함되는 수치표면모형(DSM)입니다. 지역 지형의 기복을 표현할 수 있으나 보도 경사, 연석, 교량 상판, 정류장 플랫폼 높이를 확인할 해상도는 확보하지 못했습니다. [Copernicus 공식 설명](https://dataspace.copernicus.eu/explore-data/data-collections/copernicus-contributing-missions/collections-description/COP-DEM)
- [Copernicus GLO-30 이용조건](https://documentation.dataspace.copernicus.eu/APIs/SentinelHub/Data/DEM/resources/license/License-COPDEM-30.pdf)

*Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved. The organisations in charge of the Copernicus programme by law or by delegation do not incur any liability for any use of the Copernicus WorldDEM-30.*

## 국토지리정보원 DEM

사용자가 2026년 11월 26일 직접 내려받은 `data/원본_지형_수치지도/(B080)공개DEM_37616_img_2025.zip`을 확인했습니다. 크롬의 공개DEM 목록에는 2025년 남양 도엽 `37616`으로 표시됐습니다. ZIP의 CRC 검사를 통과했고 멤버는 `37616/37616.img` 한 개입니다. 래스터 실제 메타데이터는 **90m × 90m**, EPSG:5179, float32, 255열 × 316행이며 NoData는 `-9999`입니다. 이번 다운로드의 실해상도는 앞서 확보하려던 5m와 다릅니다. [검증 기록](ngii_37616_2025/validation.json) · [국토정보맵](https://map.ngii.go.kr/ms/map/NlipMap.do?tabGb=total)

- [압축 해제한 IMG](ngii_37616_2025/37616.img)와 [동일 격자 GeoTIFF](ngii_37616_2025/37616_ngii_dem_2025_90m.tif)를 저장했습니다. GeoTIFF는 원본 셀값·좌표계·격자가 일치함을 확인했습니다.
- 만세구 면적의 약 **75.25%**, 352.665km²를 포함합니다. 서쪽과 북쪽 일부가 빠져 있습니다. 구 경계 안에 셀 중심이 있는 43,547개는 모두 유효합니다. 이 도엽만으로 구 전역을 구성할 수 없습니다.
- 바이오단지종점 `60023`과 `60022`는 모두 포함되며 모델 셀값은 각각 약 4.43m와 4.97m입니다. 높이 기준면은 ZIP과 IMG 메타데이터에 명시되지 않았습니다. 값의 차이로 두 정류장 사이의 실제 보행 경사를 계산할 수 없습니다.

## 5m 격자 DEM 제작에 필요한 자료

이번 국토정보맵의 공개DEM 다운로드는 90m 격자입니다. 프로젝트에서 5m 격자를 제작하려면 해당 지역의 1:5,000 수치지형도 등고선과 표고점을 확보하고, 높이 속성·좌표계·기준면을 확인한 뒤 지형을 보간해야 합니다. 국토연구원의 자료는 1:5,000 수치지형도 등고선 기반 DEM의 격자 간격을 5m로 설명합니다. [국토연구원 S&E 104호](https://www.krihs.re.kr/galleryDownload.es?bid=0047&list_no=32349&seq=1) · [국토지리정보원 수치지도 V2.0](https://www.data.go.kr/data/15059719/fileData.do)

2026년 11월 26일 사용자가 내려받은 1:5,000 수치지형도 남양021·022·031·032에서 [등고선 597개와 표고점 2,515개를 확보했습니다](topographic_source/README.md). EPSG:5186이며 바이오단지종점 두 곳 각각의 1km 반경을 모두 포함합니다. 이후 화성시 전체 2024년 연속수치지형도를 추가 확보해 위의 만세구 전역 DEM을 생성했습니다. [전역 원천자료](manse_gu_5m_source/README.md)

도엽 경계를 넘는 보간을 위해 대상 범위 주변 자료도 함께 확보해야 합니다. 제작 시 원천 높이와의 잔차, 도엽 경계의 연속성과 결측 범위를 검증하고, 결과를 등고선 기반 5m 격자 보간 DEM으로 표시합니다. 5m는 출력 격자 간격이며 높이 정확도는 원천자료와 보간 검증 결과에 따라 평가합니다. 확보한 90m DEM을 5m 간격으로 재표본화하는 작업은 새 지형 상세정보를 추가하지 않습니다.

## 재현

저장소 루트에서 NumPy, rasterio, pyproj, Shapely가 설치된 Python 환경으로 실행합니다. GEDTM30을 다시 다운로드하려면 첫 번째 명령에서 `--verify-only`를 빼고 실행합니다.

```powershell
python -B data/followup/three_d_source_20261126/terrain/acquire_gedtm.py --verify-only
python -B data/followup/three_d_source_20261126/terrain/prepare_terrain.py
python -B data/followup/three_d_source_20261126/terrain/verify_ngii.py
```
