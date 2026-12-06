# 만세구 전체 5m 격자 DEM

2026년 11월 26일 생성했습니다. 국토지리정보원 연속수치지형도에서 2024년 제작분을 선택해 받은 화성시 전체 등고선·표고점을 사용했습니다. 현재 만세구 경계와 주변 1km에서 등고선 9,082개, 표고점 48,935개를 추출했습니다. [원천자료와 검증](../manse_gu_5m_source/README.md)

| 파일 | 내용 |
| --- | --- |
| [완성 DEM GeoTIFF](manse_gu_contour_spot_dem_5m.tif) | EPSG:5186, 5m × 5m, 8,274열 × 6,246행, float32, 높이 단위 m, NoData `-9999`. 만세구 12개 연결성분의 경계 내부 셀 중심 18,759,810개가 모두 유효합니다. |
| [지원 유형 마스크](manse_gu_dem_5m_support.tif) | DEM과 격자가 같습니다. `0`은 구 밖, `1`은 선형 보간, `2`는 최근접 원천 높이를 배정한 외삽 셀입니다. |
| [미리보기 PNG](dem_preview.png) | 전체 만세구와 섬의 표고 분포입니다. |
| [검증 JSON](validation.json) | 입력·출력 SHA-256, 격자, 방법 비교, 결측, 원천 지원 거리, 외삽 범위와 값 보존 검사입니다. |
| [검증점 예측 CSV](heldout_spot_predictions.csv) · [큰 오차 지점 QA](heldout_outlier_qa.json) | 구 내부 표고점 41,734개를 250m 공간 블록 기준으로 5개 집단에 나눠 검증한 결과입니다. |
| [보간만 적용한 DEM](manse_gu_contour_spot_dem_5m_interpolation_only.tif) | 경계 밖 원천 지원이 없는 41,992셀을 NoData로 보존한 중간 결과입니다. |

최종 DEM의 높이 범위는 약 -3.0322~325m입니다. 음의 원천 표고를 유지했습니다. 구 경계 밖 32,919,594셀은 NoData입니다.

## 보간과 해안 외삽

등고선에 수평 0.5m 허용오차의 단순화를 적용하고, 선 위에 최대 10m 간격의 표본을 만들었습니다. 표고점과 결합한 고유 XY 제약 2,158,796개로 Delaunay 삼각망을 생성한 뒤 삼각형 내부에서 선형 보간했습니다. 같은 좌표는 1mm 단위로 묶어 표고점을 우선하고, 같은 종류 내부에서는 중앙값을 사용했습니다. 높이 차가 0.1m를 넘는 동일 좌표 충돌은 0개입니다. 등고선의 모든 선분을 강제 보존하는 constrained TIN은 적용하지 않았습니다.

보간으로 18,717,818셀을 채웠습니다. 해안 북쪽·남쪽 경계의 41,992셀, 1.0498km², 구 내부 셀의 **0.22384%**는 가장 가까운 원천 높이로 외삽했습니다. 이 셀의 원천까지 거리는 최대 503.41m, 95백분위 387.13m이고 배정 높이는 -0.13~13.68m입니다. 외삽 셀은 지원 마스크 `2`로 확인할 수 있습니다. 보완 전후의 기존 유효 셀값은 바이트 단위 SHA-256 비교에서 일치했습니다.

5m는 출력 셀 간격입니다. 원천자료의 상세도, 표고점 분포, 보간 및 외삽에 따른 불확실성이 있습니다. 높이 기준면은 제공 PRJ만으로 확인되지 않았습니다. 보도 단차·연석·교량 상판 등은 별도 측량 자료가 필요합니다.

## 방법 비교와 검증의 범위

| 방법 | 예측 가능한 검증점 | MAE | RMSE | 절대오차 95백분위 | 최대 절대오차 |
| --- | --- | --- | --- | --- | --- |
| 선형 Delaunay | 41,730 / 41,734 | 1.2682m | 1.7757m | 3.5600m | 29.2617m |
| Clough–Tocher | 41,730 / 41,734 | 1.9670m | 6.5280m | 6.1474m | 631.9391m |

선형 보간을 선택했습니다. 표고 10m 이하 검증점의 선형 MAE는 1.0176m, RMSE는 1.3639m입니다. 전체에서 절대오차 5m 초과는 200점입니다.

검증할 구 내부 표고점 집단을 학습에서 제외했지만, 동일 수치지도의 등고선과 구 밖 1km 지원점은 유지했습니다. 이 값은 방법 선택에 사용한 동일 지도 표고점 재구성 오차입니다. 독립 현장 측량 대비 정확도와 전체 공간 블록이 무관측인 경우의 오차는 별도로 검증해야 합니다. [SciPy 선형 보간](https://docs.scipy.org/doc/scipy/reference/generated/scipy.interpolate.LinearNDInterpolator.html) · [Clough–Tocher](https://docs.scipy.org/doc/scipy/reference/generated/scipy.interpolate.CloughTocher2DInterpolator.html)

## 재현

원본 ZIP 두 개가 `data`에 있는 상태에서 저장소 루트에서 순서대로 실행합니다. 첫 DEM 생성은 해안 경계의 지원 부족을 기록하고 종료코드 1로 부분 결과를 저장합니다. 이어지는 보완 명령이 외삽 마스크와 완성 DEM을 생성합니다. 보완 명령을 다시 실행하면 결과와 입력 해시·기존 값 보존을 검증합니다.

```powershell
python -B data/followup/three_d_source_20261126/terrain/manse_gu_5m_source/prepare_manse_sources.py
python -B data/followup/three_d_source_20261126/terrain/build_manse_dem.py --source data/followup/three_d_source_20261126/terrain/manse_gu_5m_source/manse_gu_elevation_sources_2024.gpkg
python -B data/followup/three_d_source_20261126/terrain/complete_manse_dem_edges.py --source data/followup/three_d_source_20261126/terrain/manse_gu_5m_source/manse_gu_elevation_sources_2024.gpkg
```
