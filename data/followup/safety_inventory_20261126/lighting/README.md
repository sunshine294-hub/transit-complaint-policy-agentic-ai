# 만세구 가로등·보안등 설치 위치 (2026-12-02 정리)

원천은 사용자가 받아 둔 화성시 공개 파일 2개입니다. 각 ZIP 안의 cp949 CSV(관리번호·읍면동명·주소·위도·경도·설치연도·지주형식·광원종류·관리기관·기준일자)를 읽었습니다. 기준일자는 모두 2022-11-30입니다.

| 원천 | 화성시 전체 | 만세구 안 | 경계 밖 50m 이내 |
|---|---|---|---|
| `data/경기도 화성시_가로등현황_20221130.zip` | 43,553 | 18,380 | 117 |
| `data/경기도 화성시_보안등 현황_20221130.zip` | 29,397 | 7,684 | 69 |

- 결과: [manse_gu_lights_20221130.geojson](manse_gu_lights_20221130.geojson)(26,250개 점, kind=street_light/security_light), [검증·해시](verification.json), [생성기](build_lighting.py)
- 보행 링크에는 `vulnerability_map/build_walk_attributes.py`가 링크 중점 25m 이내 개수(`street_light_25m`, `security_light_25m`)로 붙입니다. 보행망 길이의 7.3%가 둘 중 하나의 25m 이내입니다(보행망에는 농로·산길이 많이 포함됨).
- **설치 위치일 뿐** 실제 점등·밝기·고장 여부와 2022-12 이후 신설·철거는 담고 있지 않습니다. 보행시간이나 안전 판정에는 쓰지 않습니다.
- 횡단보도는 같은 폴더 계열의 `data/followup/field/manse_gu_crosswalks_20230210.geojson`(화성시 2023-02-10, 2,462개)를 씁니다. `data/경기도 화성시_횡단보도 shp 파일_20230210.zip`은 ZIP이 아니라 EGG 형식이며 `data/followup/field/hwaseong_crosswalks_20230210.egg`와 같은 자료입니다.

보도는 국토지리정보원 연속수치지도(경기도 화성시) 인도(보도) 레이어 `data/(B021)연속수치지도(경기도 화성시)_N3L_A0033320.zip`(2024 제작, 선 23,092개, 2026-12-02 국토정보플랫폼 신청·다운로드)를 같은 생성기가 읽어 `official_sidewalk`(15m 이내 1, 아니면 0)로 붙입니다. 만세구 보행망 길이의 10.1%가 보도 인접으로 판정됩니다(보행망에 농로·산길·단지 내 길이 많이 포함됨).

재실행: `python -I data/followup/safety_inventory_20261126/lighting/build_lighting.py` → `cd vulnerability_map && python -B build_walk_attributes.py`
