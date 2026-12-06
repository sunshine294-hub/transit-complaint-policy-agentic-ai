# 만세구·H404 보행망

| 파일 | 출처와 검증 |
| --- | --- |
| [south-korea-261123.osm.pbf](south-korea-261123.osm.pbf) | Geofabrik 한국 원본. 헤더 기준 `2026-11-23T21:21:17Z`. 292,645,568바이트이며 [제공처 MD5](south-korea-261123.osm.pbf.md5) `af0a8abf9a5ed6bdfe02254f3288f6ad`와 일치합니다. [Geofabrik 다운로드 목록](https://download.geofabrik.de/asia/south-korea/) |
| [manse-gu-suwon-osm-20261123.osm.pbf](manse-gu-suwon-osm-20261123.osm.pbf) | 분석용 추출본, 2,764,076바이트. OSM 노드 323,763개와 way 45,588개가 있고 모든 way의 참조 노드를 확인했습니다. `footway`, `pedestrian`, `path`, `steps` 태그의 way 8,520개와 `highway=crossing` 노드 2,439개가 포함됩니다. SHA-256 `a08e31061925943173e8c2fccfa7ac973f02bdf9d733ac84e4c087c16122e821`. |

추출 범위는 2026-10-01 만세구 경계와 H404 경유 순서의 좌표 124행을 WGS 84 사각 범위로 감싼 뒤 각 방향으로 0.02°를 더했습니다. 경도 126.517037~127.022394°, 위도 36.992060~37.313473°입니다. 범위에 노드가 하나 이상 있는 `highway`, `public_transport`, `railway=platform` way와 참조 노드 전체를 보관했습니다. 범위 안의 횡단로·버스 정류소·승강설비·시설 출입구 등으로 태그된 독립 노드도 포함했습니다.

추출본은 보행 경로 계산의 입력입니다. OSM 태그에 있는 통행 허용 여부를 적용하고, 산업단지 진입로와 양노리 주요 횡단 지점을 별도로 대조해야 합니다. 전체 OSM 관계를 포함한 분석에는 전국 원본을 사용하세요. 데이터는 © OpenStreetMap contributors, ODbL 1.0입니다. [OSM 저작권 및 이용 조건](https://www.openstreetmap.org/copyright)
