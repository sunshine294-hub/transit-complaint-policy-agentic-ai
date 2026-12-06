"""권익위 민원분석 API(맞춤형통계)로 화성시 민원 중 만세구 관할 지명 키워드 월별 건수 수집.
API가 키당 요청 간격 약 5분을 요구하므로 순차 실행(약 1시간 이상)."""
import csv, json, os, sys, time, urllib.parse, urllib.request
from pathlib import Path

HERE = Path(__file__).parent
URL = "https://apis.data.go.kr/1140100/minAnalsInfoView5/minStaticsInfo5"
WAIT = 310  # ponytail: 고정 간격, API가 간격 정책을 바꾸면 조정
TERMS = ["해운대", "만세구", "우정읍", "향남읍", "남양읍", "마도면", "송산면", "서신면",
         "팔탄면", "장안면", "양감면", "새솔동", "버스", "H404"]
OUT = HERE / "2026_권익위_화성시_키워드_월별.csv"
LOG = HERE / "2026_권익위_키워드_조회기록.jsonl"

def key():
    for line in (HERE.parent.parent / ".env").read_text(encoding="utf-8").splitlines():
        if line.startswith("ACRC_COMPLAINT_API_KEY="):
            return line.split("=", 1)[1].strip().strip("'\"")
    sys.exit("ACRC_COMPLAINT_API_KEY 없음")

def fetch(k, term):
    params = {"target": "pttn,dfpt,saeol,prpl", "dateFrom": "20260201000000", "dateTo": "20261129235959",
              "period": "MONTHLY", "sortBy": "NAME", "sortOrder": "true", "dataType": "json",
              "brtcNameAKeyword": "경기도/화성시", "searchword": term}
    sk = k if "%" in k else urllib.parse.quote(k, safe="")
    url = f"{URL}?serviceKey={sk}&{urllib.parse.urlencode(params)}"
    with urllib.request.urlopen(url, timeout=60) as r:
        return json.loads(r.read().decode("utf-8"), strict=False), params

def main():
    k = key()
    done = set()
    if OUT.exists():
        done = {row["키워드"] for row in csv.DictReader(OUT.open(encoding="utf-8-sig"))}
    new = not OUT.exists()
    with OUT.open("a", encoding="utf-8-sig" if new else "utf-8", newline="") as f:
        w = csv.writer(f)
        if new:
            w.writerow(["키워드", "월", "건수", "지역조건", "기간"])
        for term in [t for t in TERMS if t not in done]:
            for attempt in range(4):
                time.sleep(WAIT)
                data, params = fetch(k, term)
                with LOG.open("a", encoding="utf-8") as lg:
                    lg.write(json.dumps({"at": time.strftime("%Y-%m-%dT%H:%M:%S"), "params": params, "response": data}, ensure_ascii=False) + "\n")
                if isinstance(data, list):
                    break
                print(term, "제한/오류, 재시도", data, flush=True)
            else:
                print(term, "실패, 건너뜀", flush=True); continue
            for row in data:
                w.writerow([term, row["label"][:6], row["hits"], "경기도/화성시", "2026-02-01~2026-11-29"])
            f.flush()
            print(term, sum(r["hits"] for r in data), flush=True)

if __name__ == "__main__":
    main()
