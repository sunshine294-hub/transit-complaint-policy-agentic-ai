# 만세구 건축물대장과 건물 외곽선

2026년 11월 26일에 공개 자료를 확보했습니다. 만세구 코드는 `41591`을 사용했습니다. [만세구 경계와 코드 근거](../../../geography/README.md)

| 자료 | 내용 |
| --- | --- |
| [만세구 건축물대장 표제부 CSV](manse_gu_building_register_title_202610.csv) | 국토교통부 2026년 10월 표제부 중 만세구 76,804행입니다. 등록 높이가 양수인 행은 61,092개이고 지상층수가 양수인 행은 75,648개입니다. UTF-8 BOM이며 주소·대장 ID·높이·층수·주용도·건축면적·사용승인일 등이 있습니다. |
| [전국 건축물대장 표제부 ZIP 원본](korea_building_register_title_202610.source.zip) | 건축HUB에서 내려받은 651,441,341바이트의 원본입니다. UTF-8 파이프 구분 텍스트 `mart_djy_03.txt` 8,066,413행을 끝까지 읽어 CRC를 확인했습니다. 만세구 분석에는 위 CSV를 바로 사용할 수 있습니다. [건축HUB 대용량 제공](https://www.hub.go.kr/portal/opn/lps/idx-lgcpt-pvsn-srvc-list.do?opnLgcptTaskSeCd=03) |
| [만세구 건물 외곽선 GeoJSON.gz](manse_gu_mois_building_footprints.source.geojson.gz) | 행정안전부 도로명주소 건물 도형을 사용하는 Esri Korea 공개 레이어에서 만세구 코드를 조회해 받은 도형 87,204개입니다. 35개 응답의 고유 객체 ID 개수가 원 서버 건수와 일치합니다. 모두 기하가 유효하고 지상층수가 양수인 도형은 86,947개입니다. WGS 84, 지상·지하층수와 주소 필드가 들어 있습니다. [레이어 출처 및 이용 조건](https://www.arcgis.com/home/item.html?id=b2c7a37bac8d4e40a85435b3f3d96d05) |
| [외곽선과 표제부 결합 GeoJSON.gz](manse_gu_buildings_with_register.geojson.gz) | 도로코드·도로명 건물번호와 법정구역·지번이 모두 일치하는 유일 표제부를 외곽선 26,404개에 연결했습니다. 그중 등록 높이가 양수인 외곽선은 23,426개이며 두 출처의 양의 지상층수가 다른 외곽선은 3,738개입니다. |
| [바이오단지종점 반경 500m GeoJSON](bio_valley_buildings_within_500m.geojson) | GBIS 정류장 `233000297` (`126.7652333, 37.17245`)에서 건물 외곽선까지 EPSG:5179 직선거리 500m 이내에 드는 도형 230개입니다. 모두 지상층수가 양수입니다. 양의 등록 높이를 연결한 도형은 29개이며 그중 두 출처의 층수가 다른 도형은 5개입니다. [정류장 근거](../../field/field_survey_sites.csv) · [최초 사각영역 원응답](bio_valley_mois_footprints_envelope.source.geojson) |

등록 높이와 현장 실측 높이의 기준은 다를 수 있습니다. 표제부의 공란과 0은 CSV에 보존했습니다. GeoJSON 결합본의 `register_height_m`은 연결된 표제부에 양의 높이가 있을 때 입력했습니다. 주소가 같은 여러 동의 표제부가 있을 때는 높이를 배정하지 않았습니다. 건물 레이어와 표제부의 양의 지상층수가 다른 경우 `register_ground_floors_agree`에 `false`가 들어 있습니다. `null`은 한쪽 이상에 비교값이 없는 경우입니다.

행정구역 코드 기준 원래 도형을 보존했습니다. SGIS 기반 만세구 경계에 건물 대표점이 들어오는 도형은 86,999개입니다. 주소 코드와 경계를 함께 쓸 때는 경계 판정 기준을 명시해야 합니다.

브이월드 GIS건물통합정보 화면의 만세구 목록에서 배포 파일을 확인하지 못했고 다운로드 버튼은 로그인을 요구했습니다. 건물 외곽선은 위 행정안전부 원천의 공개 레이어에서 확보했습니다. 이 레이어는 온라인 시각화·분석을 지원하며 해외 오프라인 사용을 위한 내보내기를 금지합니다. [브이월드 GIS건물통합정보](https://www.vworld.kr/dtmk/dtmk_ntads_s002.do?svcCde=NA&dsId=18) · [Esri Korea 이용 조건](https://www.arcgis.com/home/item.html?id=b2c7a37bac8d4e40a85435b3f3d96d05)

[표제부 검증 결과](register_validation.json) · [건물 도형 검증 결과](buildings_validation.json) · [서버 제공 건수](manse_building_footprints_arcgis_count.source.json) · [레이어 메타데이터 원본](mois_building_footprints_arcgis_layer.source.json) · [아이템 이용 조건 원본](mois_building_footprints_arcgis_item.source.json)

저장소 루트에서 다음 명령으로 추출과 결합을 재현할 수 있습니다. 건물 외곽선 재다운로드에는 인터넷 연결과 Python `requests`가 필요합니다. 결합에는 `pyproj`와 `shapely`가 필요합니다.

```powershell
python -B data/followup/three_d_source_20261126/buildings/extract_building_register.py
python -B data/followup/three_d_source_20261126/buildings/download_building_footprints.py
python -B data/followup/three_d_source_20261126/buildings/build_manse_buildings.py
```
