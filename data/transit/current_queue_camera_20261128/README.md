# 공개 교통CCTV를 통한 H404 대기열 관측 검토

**공식 공개 교통영상 3개를 실제 확보·시각 검토했지만 H404 정류장 현재 대기인원은 확인하지 못했습니다. 수치는 모두 `null`이며 0명으로 바꾸지 않았습니다.** 비공개·방범 영상에는 접근하지 않았고, 얼굴 식별이나 개인별 분석을 하지 않았습니다.

2026-11-28 07:18~07:22 KST에 조회했습니다. 이는 조회·저장 시각입니다. 각 프레임에 촬영시각이 표시되지 않았고 HLS `PROGRAM-DATE-TIME`도 없어 실제 촬영시각과 지연량은 확인되지 않았습니다. HTTP `Date`는 서버 응답시각이며 카메라 촬영시각이 아닙니다.

## 확인한 원천

- [화성시 공식 공개CCTV 목록](https://its.hscity.go.kr/v1/hsits/cctvs)을 새로 받아 HTTP 200·114개를 확인했습니다. [보관 JSON](hwaseong_public_cctv.source.json), [다운로드·근접거리 검증](public_camera_probe.json), [근접카메라 CSV](nearest_hwaseong_public_cameras.csv).
- [화성시 공개CCTV 페이지](https://its.hscity.go.kr/trns/cctv)의 공개 목록 `hlsAddrHp`를 사용했습니다. 한 카메라에서 짧은 공개 세그먼트 하나를 받고 프레임 하나만 추출했습니다. PTZ나 카메라 조작을 하지 않았습니다.
- [수원시 공식 HTTP 공개영상 페이지](http://its.suwon.go.kr/trafficInfo/s5_cctvInfo.jsp)는 HTTP 200으로 확보했습니다. HTTPS는 연결시간 초과였습니다. [HTTP 조회 기록](suwon_http_probe.json), [페이지 원문](suwon_public_cctv.source.html), [공개 플레이어 원문](suwon_public_player.source.html). 페이지의 초기 카메라는 수원역광장삼거리지만 6승강장 대기영역 시야를 확인한 것이 아닙니다. 추가 재생 시도는 중지했습니다.

## 실제 프레임 검토

| H404 정류장 | 공식 카메라·거리 | 검토 결과 |
| --- | --- | --- |
| 20순번 남양아이파크 `233001503` | 31 남양LH10단지앞사거리, 17.1m | [실제 프레임](stop_20_public_frame.png). 우하단 쉼터 형태의 구조물이 일부 보이지만 화면 경계·장비에 일부 가립니다. 사람처럼 보이는 형체가 있어 0명 판정도 불가합니다. H404 정류장표지·정확한 승차방향·전체 대기영역 검증 실패 |
| 15순번 기업은행 `233001046` | 26 기업은행사거리, 37.6m | [실제 프레임](stop_15_public_frame.png). 도로·보도가 보이지만 정확한 정류장 승차영역·방향 전체 검증 실패 |
| 양노리입구 28·95순번 인근 및 북양교차로 96순번 | 61 북양교차로. 양노리입구와 580.3m·559.5m, 96순번 북양교차로와 48.4m | [실제 프레임](bukyang_public_frame.png). 자막은 `CCTV-61 북양교차로`로 공식 목록명과 일치합니다. `양노3리삼거리` 명칭으로 사용하지 않습니다. H404 정류장 대기영역·방향 확인 실패 |

공식 좌표가 가깝다는 사실만으로 카메라가 해당 정류장을 향하거나 대기열 전체를 비춘다고 볼 수 없습니다. 화면의 전체 보행자 수, 확인된 버스 승차구역 내 인원, H404를 기다리는 인원은 서로 다른 값입니다. 이번 프레임은 이 세 값 중 어느 것도 완전한 집계로 확정하지 못했습니다. 특히 H404 외 노선 승객을 분리할 근거가 없습니다.

바이오단지종점 1·124순번과 가장 가까운 목록상 공개카메라는 약 6.13km·6.11km 떨어져 있습니다. 이 목록으로 종점 대기열 관측을 할 근거는 확보하지 못했습니다. 수원역환승센터는 2층 6승강장과 공개 교차로 영상의 동일 시야를 확인하지 못했습니다.

## 결과·재현

[최종 기계 검증 JSON](camera_queue_verification.json)은 공개출처 확인·화면자막 대조·조회시각/촬영시각 분리·사각·미확인수치 `null`·프레임해시를 담습니다. 각 캡처의 URL·세그먼트·조회시각·해시는 `public_frame_capture_verification.json`, `stop_20_public_capture_verification.json`, `stop_15_public_capture_verification.json`에 있습니다.

수집 코드는 `inspect_public_cameras.py`, `capture_public_traffic_frame.py`입니다. `capture_public_traffic_frame.py 20` 또는 `15`는 해당 근접후보를 수집합니다. 새로 실행하면 새 조회시각의 영상으로 바뀌므로 보관된 프레임의 촬영시각 검증이 되는 것은 아닙니다. `python data/transit/current_queue_camera_20261128/finalize_camera_review.py`는 보관 프레임 해시와 이번 수동 검토 결과를 기록합니다.

가까운 공개영상도 정류장·방향·대기영역 전체 검증에 실패하여 이번 조사를 종료했습니다. 화면에서 보이지 않는 대기자를 0명으로 간주하거나 이 프레임을 현재 H404 대기열 실측치로 사용하면 안 됩니다.
