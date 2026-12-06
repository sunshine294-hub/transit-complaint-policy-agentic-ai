# STCIS 공개 조회로 확보한 H404 이용량과 읍면동 OD

2026-11-27에 STCIS 공개 UI와 그 UI가 호출하는 정상 조회·다운로드 경로를 확인하고 실제 응답을 저장했습니다. 로그인·신규 API 신청·외부 문의·이용신청은 하지 않았습니다. 공개 HTTP 접속은 제한된 실행환경의 소켓 오류 이후 허용된 네트워크 실행으로 성공했습니다.

**새로 확보한 자료는 H404 11월 16일 노선·시간대 이용량과 11월 14일 읍면동 OD 두 쌍입니다. 개별 카드 이용 건, H404 정류장쌍 OD, 운행편별 승하차는 확보하지 못했습니다.**

## 실제 확보값과 해석

[H404 노선·시간대 이용량 CSV](h404_route_hour_usage_20261114_16.csv)는 11월 14일의 재확인 값과 **11월 16일의 추가 확보 값**을 구분합니다. 원 JSON의 각 행에는 `opratDate`, `routeNo=H404`, `routeId=41111014`가 명시돼 있습니다. CSV의 `date_basis=explicit_opratDate_in_response`는 요청 날짜만으로 운행일을 붙이지 않았다는 뜻입니다. 공식 지표명은 ‘노선별 이용량’, 원 열은 `ginStf`입니다. 이를 정류장별 승하차 또는 실제 개인의 승하차 연결이라고 해석하지 않습니다. 11월 21일 같은 지표 조회는 자료 행이 없습니다.

[읍면동 OD CSV](town_OD_to_seodun_20261114.csv)는 다음 두 행입니다.

| 응답에 명시된 날짜 | 출발 | 도착 | 통행량 | 통행시간 표기(분) | 통행거리 표기(m) |
| --- | --- | --- | ---: | ---: | ---: |
| 2026-11-14(토) | 남양읍 | 서둔동 | 220 | 46.59 | 21,043 |
| 2026-11-14(토) | 마도면 | 서둔동 | 99 | 60.53 | 26,092 |

각 원문 표에 날짜·출발지·도착지가 실제로 나타나는지 확인했습니다. [남양읍 원문](od_namyang_to_seodun_20261114.source.html) · [마도면 원문](od_mado_to_seodun_20261114.source.html). 지표는 **일반버스·도시철도 이용 OD**이며 공개 UI의 모든 노선 집계입니다. **220·99는 H404 승객 수가 아닙니다.** 서둔동 전체가 목적지이며 수원역 6승강장만의 하차도 아닙니다. 통행시간·거리의 평균/합계 등 집계 산식과 원 하차 태그·추정 보정 포함 여부는 이번 공개 응답에서 확인되지 않아 미확인으로 남겼습니다.

## 공개 UI에서 확인한 세부단위

- [노선별 이용량](https://www.stcis.go.kr/pivotIndi/wpsPivotIndicator.do?indiClss=IC03&indiSel=IC0307&siteGb=P): `IC0307 / Z01722`, 일·노선·시간대 지표입니다. 정류장·차량·개별카드 키가 없습니다.
- [정류장별 이용량](https://www.stcis.go.kr/pivotIndi/wpsPivotIndicator.do?indiClss=IC03&indiSel=IC0308&siteGb=P): `IC0308 / Z01723`, 일·정류장·시간대 승차/하차 지표입니다. 공개 메타데이터는 `sttnIncldYn=Y`, `routeIncldYn` 공란이며 UI는 이 탭에서 노선 선택 박스를 숨깁니다. 따라서 H404와 정류장을 교차 선택하는 기능으로 확인되지 않았습니다.
- [일반버스·도시철도 OD](https://www.stcis.go.kr/pivotIndi/wpsPivotIndicator.do?indiClss=IC04&indiSel=IC0401&siteGb=P): `IC0401 / Z01712`, **읍면동 선택이 가능합니다.** 메타데이터의 `emdIncldYn=Y`와 실제 읍면동별 응답을 함께 확인했습니다. 이전 문서의 ‘공개 화면은 시군구 단위뿐’이라는 해석은 이 결과에 따라 정정해야 합니다. 공개 UI에서는 노선·정류장 선택 박스가 숨겨져 있으며, 실제 정류장쌍 OD가 아닙니다.
- 노선별 혼잡도 `IC0306 / Z01721`의 공개 정의는 수도권 광역버스·M버스 대상입니다. H404의 개별 승하차 자료로 삼지 않았습니다.

공개 페이지는 `indiInfoAjax.do`로 지표 정의를, `indicatorPivotAjax.do`로 노선 이용량을, `indicatorAjax.do`로 정형 지표를 조회합니다. 엑셀 버튼은 `indiRgrstyExcelExport.do`를 호출합니다. 이 경로들은 보관한 공개 페이지·JS에서 확인했습니다. 데이터베이스 내부 테이블을 직접 조회하거나 임의 비공개 필터를 탐색하지 않았습니다.

## 행정구역 코드 확인

11월 14일 기준 공개 시군구 선택창은 화성시를 `41590_41591_41593_41595_41597`이라는 묶음 키로 제공합니다. 이 키를 그대로 읍면동 선택 API에 전달하면 38개 읍면동 묶음이 반환됩니다. 단일 옛 화성시 키 `41590`만 보낸 초기 조회는 읍면동 목록이 비었으므로, 이를 지역 전체 데이터 부재로 해석하면 안 됩니다.

남양읍·마도면 키는 읍면동과 산하 리 코드를 묶은 값입니다. 원 제공 키를 CSV에 보존했습니다. 수원역 6승강장 공개 정류장 검색은 서둔동으로 표시하며, 서둔동의 선택 키는 `4111313100`입니다. 제공자의 지역 명칭·코드를 현재 프로젝트 경계와 자동으로 같다고 가정하지 않습니다.

## 성공으로 처리하지 않은 응답

- 수원역 6승강장 `02985`의 11월 14일·16일 정류장 보고서 조회는 HTTP 200이지만 일반 오류 HTML을 반환했습니다. 실제 승하차값을 확보한 것으로 세지 않았습니다.
- 같은 조건의 정상 다운로드 경로는 HTTP 200·CP949 CSV를 반환했지만, 내용은 요청과 다른 **어린이대공원(세종대) 7호선·2026년 5월 2~15일**입니다. 원인은 확인되지 않았습니다. 두 응답은 `excluded_filter_mismatch_response`로 기록하고 분석 CSV에서 제외했습니다. HTTP 상태나 파일 형식만으로 다운로드 성공을 판정하지 않았습니다.
- 초기 단일 화성시 코드의 시군구 OD는 ‘조회된 조건에 데이터가 없습니다’를 반환했습니다. 이후 공개 선택창의 정상 묶음 키와 읍면동 필터로 실제 두 쌍을 확인했습니다.

## 보존·재현·검증

[requests.jsonl](requests.jsonl)에 각 요청의 UTC, URL, 방법, 공개 필터, HTTP 상태, 실제 원문 파일명, 바이트 수와 SHA-256을 기록했습니다. 세션 쿠키·API 키·로그인 정보를 요청 로그에 기록하지 않습니다. [evidence.json](evidence.json)은 응답 동일성 검사와 지표별 적합성 판정입니다.

프로젝트 루트에서 아래 명령으로 같은 범위의 공개 조회를 다시 수행할 수 있습니다. 네트워크 제한환경에서는 허용된 실행이 필요하며, 실패는 사이트 데이터 없음과 구분해야 합니다.

```powershell
python -B data/followup/card/no_application_20261127/stcis/probe.py --run-dir replay_01 --phase bootstrap
python -B data/followup/card/no_application_20261127/stcis/probe.py --run-dir replay_01 --phase collect
python -B data/followup/card/no_application_20261127/stcis/probe.py --run-dir replay_01 --phase detail
python -B data/followup/card/no_application_20261127/stcis/probe.py --run-dir replay_01 --phase final
python -B data/followup/card/no_application_20261127/stcis/build_evidence.py --run-dir replay_01
```

마지막 명령은 네트워크 없이 원문 SHA-256, 노선·날짜, OD 양 끝의 명칭·날짜, 중복 키, 다운로드 필터 불일치를 검사합니다. 공개 조회의 실제 값은 제공 시점에 따라 달라질 수 있습니다. 재조회마다 `replay_01` 대신 새로운 실행 폴더명을 사용해 기존 응답과 로그를 보존합니다. 이 폴더에 보관한 이번 실행만 오프라인 재검증하려면 `python -B data/followup/card/no_application_20261127/stcis/build_evidence.py`를 실행합니다.

이번 집계 자료는 개인 기록 판정기에 입력하지 않았으며 개인 관측으로 승격하지 않았습니다.
