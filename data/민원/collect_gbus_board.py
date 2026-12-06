"""경기버스운송사업조합 교통불편신고 게시판에서 만세구 경유 노선 운수사·만세구 지명 관련 게시물 수집.
원글은 작성자만 열람 가능하므로 목록 메타데이터만, 업체 답변(RE:)은 공개글이라 본문(원글 인용 포함)까지 저장."""
import csv, html, re, sys, time, urllib.parse, urllib.request
from pathlib import Path

HERE = Path(__file__).parent
BASE = "https://www.gbus.or.kr/lost-items-and-civil-complaints-consultation/report-traffic-inconvenience"
PLACES = ["만세구", "향남", "발안", "남양", "우정", "조암", "마도", "송산", "사강", "서신", "팔탄", "장안", "양감", "새솔"]
DELAY = 0.7  # ponytail: 고정 대기, 차단되면 늘릴 것

def get(url):
    for i in range(3):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (research data collection)"})
            with urllib.request.urlopen(req, timeout=40) as r:
                time.sleep(DELAY)
                return r.read().decode("utf-8", "replace")
        except Exception as e:
            print("retry", i, e, flush=True); time.sleep(5)
    return ""

def text(s):
    s = re.sub(r"<br\s*/?>|</p>", "\n", s)
    s = html.unescape(re.sub(r"<[^>]+>", " ", s)).replace("\xa0", " ")
    return re.sub(r"[ \t]+", " ", re.sub(r"\n\s*\n+", "\n", s)).strip()

def mask(s):  # 전화번호 가림
    return re.sub(r"0\d{1,2}[-. ]?\d{3,4}[-. ]?\d{4}", "[전화번호]", s)

ROW = re.compile(r'board-category--fc">(.*?)</td>.*?board-subject--fc">(.*?)</td>.*?board-company--fc">(.*?)</td>.*?board-route--fc">(.*?)</td>.*?board-name--fc">.*?</td>.*?board-date--fc">(.*?)</td>', re.S)

def norm_co(c):
    return re.sub(r"^(화성-|시외-)", "", c.strip())

def main():
    # --recent N: 전체 게시판 최신 N쪽만 훑어 기존 CSV에 합침(자동 갱신용). 인자 없으면 전체 검색 수집.
    recent = int(sys.argv[sys.argv.index("--recent") + 1]) if "--recent" in sys.argv else 0
    routes = list(csv.DictReader((HERE.parent / "화성시_만세구_노선별_정류소요약.csv").open(encoding="utf-8-sig")))
    manse = {(norm_co(r["운수사"]), r["노선번호"].strip()) for r in routes}
    ops = sorted({norm_co(r["운수사"]) for r in routes})
    list_path = HERE / "경기버스조합_교통불편신고_만세구관련_목록.csv"
    detail_path = HERE / "경기버스조합_교통불편신고_만세구관련_공개답변.csv"
    posts, old_detail = {}, {}
    if recent:
        if list_path.exists():
            for r in csv.DictReader(list_path.open(encoding="utf-8-sig")):
                r["수집조건"] = set(filter(None, r["수집조건"].split("|"))); posts[r["게시번호"]] = r
        if detail_path.exists():
            old_detail = {d["게시번호"]: d for d in csv.DictReader(detail_path.open(encoding="utf-8-sig"))}
        queries = [("", "")]
    else:
        queries = [("b.etc1", o) for o in ops] + [("title_content", p) for p in PLACES]
    for field, kw in queries:
        page = 1
        while not recent or page <= recent:
            q = f"&field={field}&keyword={urllib.parse.quote(kw)}" if field else ""
            body = get(f"{BASE}?tpf=board/list&board_code=5{q}&page={page}")
            tb = re.search(r"<tbody.*?</tbody>", body, re.S)
            rows = ROW.findall(tb.group(0)) if tb else []
            if not rows:
                break
            for cat, subj, co, route, date in rows:
                m = re.search(r"(?<!_)code=(\d+)", subj) or re.search(r"onclickView\(\d+,\s*(\d+)\)", subj)
                if not m:
                    continue
                code, title = m.group(1), text(subj)
                if recent and norm_co(text(co)) not in ops and not any(k in title for k in PLACES):
                    continue
                p = posts.setdefault(code, {"게시번호": code, "구분": text(cat).strip("[]"), "제목": title,
                    "업체명": text(co), "노선번호": text(route), "등록일": text(date).strip(),
                    "답변글": "Y" if title.startswith("RE:") else "N", "수집조건": set()})
                p["수집조건"].add("최신글" if recent else f"{'업체' if field == 'b.etc1' else '제목+내용'}={kw}")
            print(field or "recent", kw, "page", page, "누적", len(posts), flush=True)
            page += 1
    for p in posts.values():
        p["만세구경유노선"] = "Y" if (norm_co(p["업체명"]), p["노선번호"]) in manse else "N"
        p["제목지명"] = "|".join(k for k in PLACES if k in p["제목"])
        p["원문URL"] = f"{BASE}?tpf=board/view&board_code=5&code={p['게시번호']}"
    keep = [p for p in posts.values() if p["만세구경유노선"] == "Y" or any(c.startswith("제목+내용") for c in p["수집조건"]) or p["제목지명"]]
    detail = []
    for p in keep:
        if p["답변글"] != "Y":
            continue
        if p["게시번호"] in old_detail:
            d = old_detail[p["게시번호"]]; p["본문지명"] = d.get("본문지명", ""); detail.append(d); continue
        body = get(p["원문URL"])
        m = re.search(r'<section class="board-conts--fc">(.*?)</section>', body, re.S)
        full = mask(text(m.group(1))) if m else ""
        reply, _, orig = full.partition("[원글]")
        orig = orig.lstrip("- \n")
        hits = "|".join(k for k in PLACES if k in full)
        p["본문지명"] = hits
        detail.append({"게시번호": p["게시번호"], "등록일": p["등록일"], "업체명": p["업체명"], "노선번호": p["노선번호"],
                       "구분": p["구분"], "제목": p["제목"], "만세구경유노선": p["만세구경유노선"], "본문지명": hits,
                       "업체답변": reply.strip(), "원글인용": orig.strip(), "원문URL": p["원문URL"]})
    cols = ["게시번호", "등록일", "구분", "제목", "업체명", "노선번호", "답변글", "만세구경유노선", "제목지명", "본문지명", "수집조건", "원문URL"]
    keep.sort(key=lambda p: (p["등록일"], int(p["게시번호"])), reverse=True)
    with list_path.open("w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, cols, extrasaction="ignore"); w.writeheader()
        for p in keep:
            w.writerow({**p, "수집조건": "|".join(sorted(p["수집조건"])), "본문지명": p.get("본문지명", "")})
    detail.sort(key=lambda d: (d["등록일"], int(d["게시번호"])), reverse=True)
    dcols = ["게시번호", "등록일", "업체명", "노선번호", "구분", "제목", "만세구경유노선", "본문지명", "업체답변", "원글인용", "원문URL"]
    with detail_path.open("w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, dcols, extrasaction="ignore"); w.writeheader(); w.writerows(detail)
    print("완료: 목록", len(keep), "공개답변", len(detail), "만세구노선", sum(p["만세구경유노선"] == "Y" for p in keep), flush=True)

if __name__ == "__main__":
    main()
