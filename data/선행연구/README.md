# 목적지가 없는 상황의 대체경로 안내: 선행연구 조사

조사일: 2026-12-05. 대상: 이 프로젝트의 대중교통 불편 상황에서 이용자가 목적지를 입력하지 않았을 때 제공할 수 있는 이동 안내. 공개 논문 PDF 7건과 검색 가능한 본문 TXT를 저장했습니다. 05번은 2025년 출판 논문의 **2024년 공개 초고**입니다.

## 조사 결과

**목적지 사전 입력을 생략하고 이동을 예측하는 연구, 추정한 이동 의도를 바탕으로 선제 경로 추천을 제안하는 연구, 특정 목적지 선택 없이 여러 지점까지의 경로·도달권을 계산하는 연구는 있습니다.** 그러나 이번 조사에서 ‘목적지도 이동 이력도 없는 대중교통 이용자에게 기존 이동의 대체경로를 추천하고 그 효과까지 실증한 연구’는 확인하지 못했습니다. 이를 해당 연구가 전 세계에 없다는 뜻으로 해석하면 안 됩니다.

다음 세 상황을 구분해야 합니다.

- **목적지는 있지만 입력하지 않은 경우:** 이력·현재 궤적 등으로 추정할 수 있습니다. 01·02·06·07번이 관련됩니다. 추정 없이 개인에게 최적인 경로가 정해진다는 근거는 아닙니다.
- **목적지를 아직 정하지 않은 경우:** 출발지·시각·허용시간으로 갈 수 있는 지점과 경로를 제시할 수 있습니다. 03·04·05번이 관련됩니다. 여러 지점까지의 경로 계산과 개별 대체경로의 추천·효과 검증은 다릅니다.
- **민원에 노선·정류장·시간만 있는 경우:** 같은 진행방향의 다른 노선이나 환승 거점을 후보로 제시할 수 있더라도, 같은 목적지에 도달하는지와 시간이 줄어드는지는 목적지 또는 이동 구간을 확인해야 판단할 수 있습니다. 이는 아래 문헌을 프로젝트에 적용한 해석입니다.

먼저 읽을 자료는 **02번 §3.2 → 03번 초록·서론 → 07번 개인화 분류 → 01번**입니다.

## 01. 목적지 사전 입력 없는 경로 예측과 안내 구조

**Ye, Ning; Wang, Zhong-qin; Malekian, Reza; Lin, Qiaomin; Wang, Ru-chuan. (2015). A Method for Driving Route Predictions Based on Hidden Markov Model. Mathematical Problems in Engineering, 2015, Article 824532, 12 pages.**

- DOI·출판사: https://doi.org/10.1155/2015/824532
- 저장 PDF: [01_Ye_2015_HMM_Driving_Route_Predictions.pdf](01_Ye_2015_HMM_Driving_Route_Predictions.pdf)
- 공개 원문: https://repository.up.ac.za/bitstreams/b564f8fb-21bd-4a10-98d7-6c4426256a8a/download
- 확인 위치: PDF 1쪽 초록·서론, §2 시스템 구조, §6 실험, §7 결론.
- 내용: 출발지·목적지를 미리 입력하지 않고 이미 지나온 경로와 학습자료를 이용해 이후 전체 경로를 예측합니다. HMM과 Viterbi 알고리즘을 사용하며, 예측 결과와 교통정보를 결합하는 경로 추천 시스템 구조를 제시합니다.
- 관련성: ‘목적지 입력 없이 경로 안내를 지원한다’는 기술적 방향에 가장 가까운 수집 자료입니다.
- 한계: **자가용 주행 연구**입니다. 실험의 핵심은 경로 예측이며, 목적지가 없는 대중교통 승객의 대체노선 안내 효과나 실제 혼잡 회피 효과를 입증한 것으로 인용하면 안 됩니다. 이동이력·현재까지의 주행 정보가 필요합니다.

## 02. 명시적 요청 없는 선제 경로 추천

**Oberoi, Kamaldeep Singh. (2024). Personalisation in Mobility-as-a-Service: Where We Are and How to Move Forward. Proceedings of VEHITS 2024, 352–360.**

- DOI: https://doi.org/10.5220/0012687100003702
- 저장 PDF: [02_Oberoi_2024_Proactive_MaaS_Recommendations.pdf](02_Oberoi_2024_Proactive_MaaS_Recommendations.pdf)
- 공개 원문: https://www.scitepress.org/Papers/2024/126871/126871.pdf
- 확인 위치: **§3.2 Proactive Route Recommendations, 인쇄 p.357 / PDF 6쪽**.
- 내용: 평소 이동에서 출발지·목적지·이동시각을 예상하고, 사용자 선호에 맞춰 가능한 경로들을 순위화해 명시적 요청 없이 추천하는 방향을 제안합니다.
- 관련성: 목적지 입력을 매번 요구하지 않는 이동 지원 서비스의 개념적 선행으로 활용할 수 있습니다.
- 한계: **문헌 검토와 연구 방향 제안**이며, 이 논문이 선제 추천 시스템을 구현해 효과를 실증했다는 뜻은 아닙니다. 목적지를 추정하는 것이지 목적지 정보가 불필요하다는 주장도 아닙니다.

## 03. 단일 목적지를 선택하지 않고 여러 지점까지 경로 계산

**Sauer, Jonas; Wagner, Dorothea; Zündorf, Tobias. (2020). An Efficient Solution for One-To-Many Multi-Modal Journey Planning. OASIcs, 85, Article 1, 1:1–1:15, ATMOS 2020.**

- DOI·출판사: https://doi.org/10.4230/OASIcs.ATMOS.2020.1
- 저장 PDF: [03_Sauer_2020_One_to_Many_Journey_Planning.pdf](03_Sauer_2020_One_to_Many_Journey_Planning.pdf)
- 공개 원문: https://drops.dagstuhl.de/storage/01oasics/oasics-vol085-atmos2020/OASIcs.ATMOS.2020.1/OASIcs.ATMOS.2020.1.pdf
- 확인 위치: PDF 1–3쪽, 초록과 §1.
- 내용: 출발시각·단일 출발지와 **대상 지점 집합**이 주어졌을 때, 이동시간과 환승 수를 고려해 각 지점까지 최적 경로를 계산합니다. ULTRA와 (R)PHAST를 결합하고 CSA·RAPTOR에 적용합니다. POI 탐색과 등시간권 계산에 사용할 수 있습니다.
- 관련성: 사용자에게 단일 목적지를 먼저 고르게 하지 않고 ‘갈 수 있는 여러 지점과 경로’를 계산하는 알고리즘 근거입니다.
- 한계: 계산할 대상 집합·교통망은 필요합니다. **개인 목적지를 모르면서 하나의 최적 대체경로를 선정하는 문제를 해결한 논문은 아닙니다.**

## 04. 목적지 없이 대중교통·보행 도달권 표시

**Forsch, Axel; Dehbi, Youness; Niedermann, Benjamin; Oehrlein, Johannes; Rottmann, Peter; Haunert, Jan-Henrik. (2021). Multimodal travel-time maps with formally correct and schematic isochrones. Transactions in GIS, 25(6), 3233–3256.**

- DOI: https://doi.org/10.1111/tgis.12821
- 저장 PDF: [04_Forsch_2021_Multimodal_Travel_Time_Maps.pdf](04_Forsch_2021_Multimodal_Travel_Time_Maps.pdf)
- 공개 원문: https://e-docs.geo-leo.de/server/api/core/bitstreams/32651f9d-d4a3-447f-94f0-40509d410641/content
- 저자 대학 데모: https://www2.geoinfo.uni-bonn.de/html/visualization/multimodal_traveltime-maps/
- 확인 위치: PDF 1쪽 초록과 §1–2.
- 내용: 출발지·출발시각·시간예산에서 대중교통 시간표와 보행망을 결합해 도달가능한 도로망을 계산하고, 영역 경계를 단순화해 표시합니다.
- 관련성: ‘현재 위치에서 30분 또는 60분 안에 어디까지 갈 수 있는가’를 보여 주는 목적지 없는 안내의 근거입니다.
- 한계: **도달권의 계산·지도 표현 연구**입니다. 개별 대체경로 추천의 만족도·대기 절감 효과를 입증한 것은 아닙니다. 정확성은 입력 교통망·시간표에 대한 성질입니다.

## 05. GTFS 기반 시공간 교통망·도달권 도구

**Liu, Diyi; Guo, Jing; Gu, Yangsong; King, Meredith; Han, Lee D.; Brakewood, Candace. (2025). Analyzing Transit Systems Using General Transit Feed Specification (GTFS) by Generating Spatiotemporal Transit Networks. Information, 16(1), 24.**

- 출판 논문 DOI·본문: https://doi.org/10.3390/info16010024 / https://www.mdpi.com/2078-2489/16/1/24
- 저장 PDF: [05_Liu_2025_GTFS_Spatiotemporal_Networks.pdf](05_Liu_2025_GTFS_Spatiotemporal_Networks.pdf)
- **저장본의 실제 판본:** 2024-08-22 공개 초고, 제목은 *GTFS2STN: Analyzing GTFS Transit Data by Generating Spatiotemporal Transit Network*, 13쪽. 출판 최종본이 아닙니다.
- 공개 초고: https://arxiv.org/abs/2405.02760 / https://arxiv.org/pdf/2405.02760
- 출판사 최종 PDF는 다운로드 시 HTTP 403으로 저장하지 못하여 공개 초고를 저장했습니다. 두 판본을 서로 다른 연구로 세면 안 됩니다.
- 확인 위치: 저장 초고의 isochrone 관련 절 및 그림, 출판사 본문의 Examples and Usages.
- 내용: GTFS를 시공간 교통망으로 변환하는 GTFS2STN 도구를 제시하며 도달권 지도와 지점 간 이동시간 분석을 지원합니다.
- 관련성: 목적지를 지정하지 않은 출발지 기준 도달권을 실제 대중교통 자료로 구현하는 참고자료입니다.
- 한계: **접근성·이동시간 분석 도구**입니다. 목적지 없는 승객에게 실시간 대체경로를 추천해 효과를 검증한 연구는 아닙니다. 초고와 최종본의 세부 실험·수치가 같다고 전제하면 안 됩니다.

## 06. 부분 이동궤적으로 목적지 추정

**Krumm, John; Horvitz, Eric. (2006). Predestination: Inferring Destinations from Partial Trajectories. UbiComp 2006, LNCS 4206, 243–260.**

- DOI: https://doi.org/10.1007/11853565_15
- 저장 PDF: [06_Krumm_Horvitz_2006_Predestination.pdf](06_Krumm_Horvitz_2006_Predestination.pdf)
- 저자 소속기관 서지: https://www.microsoft.com/en-us/research/publication/predestination-inferring-destinations-from-partial-trajectories/
- 공개 원문: https://www.microsoft.com/en-us/research/wp-content/uploads/2006/09/predestination.pdf
- 확인 위치: PDF 1–2쪽 초록·서론.
- 내용: 현재까지의 GPS 이동궤적과 과거 목적지·이동 특성 등을 결합해 목적지 확률분포를 추정합니다. 처음 방문하는 위치도 고려하는 모델을 제시합니다.
- 관련성: 목적지를 입력받는 대신 추정하는 처리의 기초 문헌입니다.
- 한계: **운전자 목적지 예측 연구**입니다. 버스 대체경로 안내나 목적지가 정해지지 않은 탐색 여행의 직접 선행은 아닙니다.

## 07. 대중교통 개인화 안내의 체계와 선제 안내 조건

**van Ardenne, Michelle T.; Cebecauer, Matej; Cats, Oded; Ma, Zhenliang. (2025). Personalised passenger information systems in public transport: a review and a 5-level personalisation taxonomy. Transport Reviews, 45(6), 1016–1047.**

- DOI: https://doi.org/10.1080/01441647.2025.2537203
- 저장 PDF: [07_van_Ardenne_2025_Personalised_Passenger_Information_Review.pdf](07_van_Ardenne_2025_Personalised_Passenger_Information_Review.pdf)
- 공개 원문: https://pure.tudelft.nl/ws/portalfiles/portal/257310429/Personalised_passenger_information_systems_in_public_transport_a_review_and_a_5-level_personalisation_taxonomy.pdf
- 확인 위치: 본문의 system trigger 정의와 conditional personalisation / Navi 사례. 저장본에는 대학 표지 등이 있어 인쇄 쪽수와 PDF 순번이 다릅니다.
- 내용: 40편의 연구를 검토해 개인화 여객 안내를 다섯 수준으로 분류합니다. 추론한 이동 의도에 따라 시스템이 먼저 안내하는 방식도 다룹니다.
- 관련성: 이용자가 매번 요청하지 않아도 정보가 제공되는 대중교통 안내의 개념·사례를 정리하는 데 적합합니다.
- 한계: **선제 안내가 목적지 무입력을 뜻하지 않습니다.** 논문이 소개하는 Navi는 여행 시작 전에 목적지를 입력해야 한다고 명시합니다. 리뷰에 소개된 시스템 모두를 목적지 없는 안내 사례로 인용하면 안 됩니다.

## 프로젝트에 적용할 때의 대안

아래는 문헌의 실증 결과가 아닌, 조사에 근거한 설계 제안입니다.

1. 이력도 목적지도 없으면 출발지·시각·허용 도보/총시간으로 **도달 가능한 지점과 이동 후보**를 제공합니다(03–05). 목적지 선택 전에는 ‘원래 이동보다 빠른 대체경로’라고 확정하지 않습니다.
2. 이동 이력이 있고 이용자가 이를 허용하면 목적지를 추정해 후보를 확인받은 뒤 해당 목적지의 대체경로를 비교합니다(01·02·06). 추정 확률과 오추정 시 처리를 별도로 검증해야 합니다.
3. 이력이 없고 민원 정보만 있으면 ‘어디까지 이동하시나요?’ 또는 환승 거점/진행방향 선택으로 최소 정보를 추가 확인합니다. 07번은 자동화 수준과 실제 필요 입력을 구분할 근거가 됩니다.

발표에는 다음과 같이 범위를 밝혀 인용할 수 있습니다.

> 목적지 사전 입력을 생략하는 이동 지원은 이동 이력 기반의 경로·목적지 예측과 선제 추천 관점에서 논의되어 왔다(Ye et al., 2015; Krumm & Horvitz, 2006; Oberoi, 2024). 별도로 단일 출발지에서 여러 지점까지의 경로와 도달권을 계산하는 연구도 존재한다(Sauer et al., 2020; Forsch et al., 2021). 본 프로젝트는 목적지 미입력 시 이동 후보를 먼저 제공하고, 목적지를 확인한 뒤 개인별 대체경로를 비교하는 방식을 검토한다.

## 검색·검증 기록

- 검색어: `destination independent public transport route recommendations`, `unknown destination route recommendation`, `A Method for Driving Route Predictions Based on Hidden Markov Model`, `one-to-many multi-modal journey planning`, `multimodal travel-time maps isochrones`, `proactive route recommendations MaaS`, `personalised passenger information systems`, `목적지 미입력 경로 논문` 등.
- 두 탐색 담당이 도달권·복수지점 경로 계산과 목적지 추정·선제 안내를 나누어 조사했고, 수집 담당이 원문 제목·저자·내용과 적용 한계를 재확인했습니다.
- 목적지가 이미 주어진 공통노선/hyperpath 및 운행중단 대체경로 논문은 목적지 없는 안내의 직접 근거로 채택하지 않았습니다.
- 저장된 PDF는 `%PDF` 형식, 전체 페이지 파싱, 텍스트 추출, 첫 페이지 렌더링으로 확인했습니다. 파일별 URL·최종 URL·쪽수·크기·SHA-256·다운로드 실패 후 대체경로는 [download_manifest.json](download_manifest.json)에 기록했습니다.
- [collect_papers.py](collect_papers.py)는 공개 원문 재수집용입니다. 실행 시 같은 이름의 PDF·TXT와 다운로드 기록을 갱신합니다. 네트워크 접근이 필요합니다. `python collect_papers.py`는 전체, `python collect_papers.py 07`은 07번을 수집합니다.
- 검색 가능한 TXT는 PDF에서 추출한 보조자료이며 번역본이 아닙니다. 수식·표·문자 간격은 원본 PDF를 기준으로 확인하십시오.
