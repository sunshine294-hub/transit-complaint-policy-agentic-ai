"""Check the public MOLIT route-stop usage API using an existing project key."""

from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import unquote
from xml.etree import ElementTree
import json
import os
import re

import requests


HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[4]
BASE = "https://apis.data.go.kr/1613000/"
SERVICES = {
    "route_stop": BASE + "RoutebyStopTripVolume/getDailyRoutebyStopTripVolume",
    "stop_route": BASE + "StopbyRouteTripVolume/getDailyStopbyRouteTripVolume",
}
TESTS = [
    ("route_stop", "20261121", "41590", {"rte_id": "41111014"}),
    ("route_stop", "20261121", "41591", {"rte_id": "41111014"}),
    ("route_stop", "20261121", "41593", {"rte_id": "41111014"}),
    ("route_stop", "20261121", "41113", {"rte_id": "41111014"}),
    ("route_stop", "20261121", "41117", {"rte_id": "41111014"}),
    ("route_stop", "20261114", "41590", {"rte_id": "41111014"}),
    ("route_stop", "20261114", "41591", {"rte_id": "41111014"}),
    ("route_stop", "20261121", "41591", {}),
    ("route_stop", "20250801", "29140", {"rte_id": "00000005", "ctpv_cd": "29"}),
    ("stop_route", "20261121", "41591", {}),
    ("stop_route", "20261114", "41591", {}),
    ("stop_route", "20261121", "41113", {}),
]


def existing_key():
    key = os.environ.get("DATA_GO_KR_SERVICE_KEY")
    if not key:
        assignment = re.search(r"(?m)^DATA_GO_KR_SERVICE_KEY\s*=\s*(.+)$",
                               (ROOT / ".env").read_text(encoding="utf-8-sig"))
        if assignment:
            key = assignment[1]
    if not key:
        raise SystemExit("No existing DATA_GO_KR_SERVICE_KEY.")
    return unquote(key.strip().strip("\"'"))


def query(test, key):
    service, day, district, filters = test
    parameters = dict(opr_ymd=day, ctpv_cd="41", sgg_cd=district, pageNo=1,
                      numOfRows=5, dataType="JSON")
    parameters.update(filters)
    url = SERVICES[service]
    outcome = {"service": service, "query": parameters, "url": url}
    try:
        response = requests.get(url, params={**parameters, "serviceKey": key}, timeout=25)
    except requests.RequestException as error:
        outcome["error_type"] = type(error).__name__
        return outcome
    outcome["http"] = response.status_code
    try:
        document = response.json()
    except ValueError:
        try:
            tree = ElementTree.fromstring(response.content)
        except ElementTree.ParseError:
            outcome["response_format"] = "unparsed"
            return outcome
        outcome["result_code"] = tree.findtext(".//returnReasonCode") or tree.findtext(".//resultCode")
        outcome["message"] = tree.findtext(".//returnAuthMsg") or tree.findtext(".//resultMsg")
    else:
        envelope = document.get("response", document)
        header = envelope.get("header", {})
        body = envelope.get("body", {})
        outcome["result_code"] = header.get("resultCode")
        outcome["message"] = header.get("resultMsg")
        outcome["total_count"] = body.get("totalCount") if isinstance(body, dict) else None
        if outcome["total_count"] not in (None, 0, "0"):
            outcome["sample_response_body"] = body
    return outcome


if __name__ == "__main__":
    key = existing_key()
    with ThreadPoolExecutor(max_workers=3) as pool:
        outcomes = list(pool.map(lambda test: query(test, key), TESTS))
    audit = json.dumps(outcomes, ensure_ascii=False, indent=2).replace(key, "[redacted]")
    (HERE / "molit_official_api_checks.json").write_text(audit + "\n", encoding="utf-8")
    for result in outcomes:
        print(result["service"], result["query"]["opr_ymd"], result["query"]["sgg_cd"],
              result.get("http"), result.get("result_code"), result.get("total_count"), result.get("error_type"))
