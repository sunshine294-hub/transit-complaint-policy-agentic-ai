# 만세구 교통관제 CCTV 좌표

후속 수집으로 방범 목적 CCTV 표준자료를 별도 확보했습니다. 2026-02-01 기준 만세구 5,455행·고유좌표 2,502개이며, [방범 CCTV 원본·CSV·GeoJSON과 검증](../../safety_inventory_20261126/cctv/README.md)에서 확인할 수 있습니다. 아래는 먼저 확보한 ITS 교통관제 목록과 당시 접근 실패 기록입니다.

2026년 11월 26일 화성특례시 교통정보센터 공개 CCTV 목록에서 114행을 받았습니다. 목록에는 개별 등록일이나 최종 갱신일이 없습니다. 좌표를 2026년 10월 1일 기준 만세구 경계와 대조한 결과, 구 안에 들어오는 CCTV는 **37개 지점**이며 지점 좌표와 `cctv_id`는 모두 고유합니다. [화성특례시 CCTV 지도](https://its.hscity.go.kr/trns/cctv) · [공개 목록 원본 주소](https://its.hscity.go.kr/v1/hsits/cctvs)

- [만세구 GeoJSON](manse_gu_its_cctv.geojson) · [만세구 CSV](manse_gu_its_cctv.csv). 위치명과 시설 ID를 보존했습니다. 좌표는 WGS 84이며 GeoJSON에서 경도, 위도 순서입니다. `cctv_kind_code`와 `source_division_id`는 원본 코드입니다.
- [화성시 원본 JSON](hwaseong_its_cctv.source.json) · [검증 기록](validation.json) · [추출 코드](build_cctv.py). 바이오단지종점 `60022`와 `60023`의 반경 500m 안에 이 목록으로 확인된 점은 각각 0개입니다. 방범용과 시설 관리용을 포함한 만세구 CCTV 전체 설치 여부는 이 목록으로 판단할 수 없습니다.

방범용 등을 포함하는 [전국 CCTV 표준 파일](https://www.data.go.kr/data/15013094/standard.do)은 제공처 연결이 HTTP 403으로 끝났습니다. [경기데이터드림 CCTV CSV](https://www.data.go.kr/data/74100/linkedData.do)는 보안 차단 안내 HTML을 반환했고, [화성 데이터로 자료](https://data.hscity.go.kr/external/dataList/dataDtlView.do?dataCd=DAT0000037)는 다운로드 요청에서 연결이 끊겼습니다. 이 세 경로의 자료는 확보되지 않았습니다.
