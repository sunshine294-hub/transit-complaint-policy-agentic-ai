"""Read the official public route-onboard indicator for the two requested dates."""

from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
from pathlib import Path
import json
import re

from bs4 import BeautifulSoup
import requests


HERE = Path(__file__).resolve().parent
BASE = "https://www.stcis.go.kr/pivotIndi/"
PAGE = BASE + "wpsPivotIndicator.do?indiClss=IC03&indiSel=IC0303&siteGb=P"
DAYS = ("2026-10-17", "2026-11-14", "2026-11-21")
PUBLIC_FORM_FIELDS = (
    "searchFromYear searchToYear searchFromMonth searchToMonth searchAreaGubun "
    "zoneSd zoneSgg zoneEmd zoneDstrct selectZoneSd selectZoneSgg tcboIdSttn "
    "excclcAreaCdSttn sttnId sttnIdGrp sttnSdCd sttnSggCd searchODAreaGubun "
    "searchODAreaGubun_2 searchStgptZoneSd searchStgptZoneSgg searchStgptZoneEmd "
    "searchAlocZoneSd searchAlocZoneSgg searchAlocZoneEmd mnbyTblNm yrbyTblNm "
    "dstrctTblNm mnbyDstrctTblNm yrbyDstrctTblNm"
).split()


def collect(day):
    with requests.Session() as session:
        session.headers.update({
            "Referer": PAGE, "X-Requested-With": "XMLHttpRequest", "User-Agent": "Mozilla/5.0",
        })
        session.get(PAGE, timeout=18).raise_for_status()
        parameters = dict.fromkeys(PUBLIC_FORM_FIELDS, "")
        parameters.update(
            indiCd="Z01709", indiNm="노선·정류장 지표(노선별 차내 재차인원)", siteGb="P",
            searchDateGubun="3", searchFromDay=day, searchFromDayDD=day.replace("-", ""),
            searchToDay=day, tcboId="08", excclcAreaCd="", routeId="41111014",
            routeSdCd="41", routeSggCd="41", rdStgptSel="N", rdAlocSel="N", pgngYn="N",
            daybyTblNm="DM_RUTBY_PASGR_T",
        )
        response = session.post(BASE + "indicatorAjax.do", data=parameters, timeout=35)
        response.raise_for_status()
    body = re.sub(r";jsessionid=[^\s\"'<>?]+", "", response.content.decode("utf-8"), flags=re.I)
    source = BeautifulSoup(body, "html.parser")
    has_values = bool(source.select_one("#firstcol tr") and source.select_one("#firstTr td"))
    displayed = source.get_text(" ", strip=True)
    if has_values:
        status = "published"
    elif "조회된 조건에 데이터가 없습니다" in displayed:
        status = "no_data_returned"
    else:
        raise RuntimeError(f"Unexpected STCIS response for {day}: HTTP {response.status_code}")
    filename = f"stcis_h404_onboard_{day}.source.html"
    saved = body.encode("utf-8")
    (HERE / filename).write_bytes(saved)
    return {
        "service_date_requested": day, "status": status, "http_status": response.status_code,
        "stop_rows": len(source.select("#firstcol tr")), "hour_columns": len(source.select("#divHeader .tableHeader")),
        "source_file": filename, "sanitized_sha256": sha256(saved).hexdigest(),
        "queried_url": BASE + "indicatorAjax.do", "stcis_route_id": parameters["routeId"],
    }


if __name__ == "__main__":
    with ThreadPoolExecutor(max_workers=3) as pool:
        results = list(pool.map(collect, DAYS))
    (HERE / "stcis_onboard_query_coverage.json").write_text(
        json.dumps(results, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(results, ensure_ascii=False, indent=2))
