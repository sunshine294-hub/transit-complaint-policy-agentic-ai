import csv
import hashlib
import io
import re
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import parse_qs, urljoin, urlsplit

import requests
import truststore
from bs4 import BeautifulSoup
from pypdf import PdfReader


HERE = Path(__file__).resolve().parent
REPO = HERE.parents[3]
ORIGIN = "https://www.hu.or.kr"
LISTS = {
    "city": "hu_schedule_city.source.html",
    "village": "hu_schedule_village.source.html",
}
ROUTE_PATTERN = re.compile(r"(?<![A-Z0-9])H\d+(?:-\d+)?[A-Z]?(?![A-Z0-9])")
EFFECTIVE_DATE = re.compile(r"(?<!\d)(20\d{2}|\d{2})\s*[.년-]\s*(\d{1,2})\s*[.월-]\s*(\d{1,2})(?!\d)")


def digest(content):
    return hashlib.sha256(content).hexdigest()


def read_target_names():
    with (HERE.parent / "gbis_route_sample_coverage.csv").open(encoding="utf-8-sig", newline="") as file:
        return {
            row["route_name"].upper(): row["route_id"]
            for row in csv.DictReader(file)
            if ROUTE_PATTERN.fullmatch(row["route_name"].upper())
        }


def effective_date(title):
    match = EFFECTIVE_DATE.search(title)
    if not match:
        return ""
    year, month, day = (int(value) for value in match.groups())
    return f"{year if year >= 2000 else 2000 + year:04}-{month:02}-{day:02}"


def index_posts(targets):
    for board, filename in LISTS.items():
        soup = BeautifulSoup((HERE / filename).read_bytes(), "html.parser")
        table = soup.find("table", class_="table")
        if table is None or not table.find("tbody"):
            table = soup.select("table")[0]
        for row in table.select("tbody tr"):
            post = row.select_one('a[href*="q_bbscttSn"]')
            if post is None:
                continue
            title = post.get_text(" ", strip=True)
            routes = set(ROUTE_PATTERN.findall(title.upper()))
            if re.search(r"H120A\s*[,/]\s*B", title.upper()):
                routes.add("H120B")
            matches = sorted(routes & targets.keys())
            if not matches:
                continue
            _, _, _, posted, *_ = [cell.get_text(" ", strip=True) for cell in row.find_all("td", recursive=False)]
            post_url = urljoin(ORIGIN, post["href"])
            post_id = parse_qs(urlsplit(post_url).query)["q_bbscttSn"][0]
            attachments = row.select('a[href*="ND_fileDownload"]')
            for attachment in attachments:
                file_url = urljoin(ORIGIN, attachment["href"])
                file_id = parse_qs(urlsplit(file_url).query)["q_fileSn"][0]
                yield {
                    "board": board,
                    "route_names": "|".join(matches),
                    "route_ids": "|".join(targets[name] for name in matches),
                    "title": title,
                    "posted": posted,
                    "effective_date_from_title": effective_date(title),
                    "post_url": post_url,
                    "download_url": file_url,
                    "file_key": f"hu_{post_id}_{file_id}",
                }


def local_pdfs():
    return {
        digest(path.read_bytes()): path
        for path in sorted((REPO / "data").rglob("*.pdf"), reverse=True)
    }


def fetch(post, already_present):
    destination = HERE / "operator_pdfs" / (post["file_key"] + ".source.pdf")
    try:
        if destination.exists():
            blob = destination.read_bytes()
            path = destination
        else:
            response = requests.get(
                post["download_url"],
                headers={"User-Agent": "Mozilla/5.0", "Referer": post["post_url"]},
                timeout=(10, 22),
            )
            response.raise_for_status()
            blob = response.content
            path = already_present.get(digest(blob), destination)
        if not blob.startswith(b"%PDF-"):
            raise ValueError("attachment did not return a PDF")
        pages = len(PdfReader(io.BytesIO(blob)).pages)
        if not pages:
            raise ValueError("PDF has no pages")
        if not path.exists():
            path.write_bytes(blob)
        return {
            **post, "status": "available", "workspace_file": path.relative_to(REPO).as_posix(),
            "bytes": len(blob), "pages": pages, "sha256": digest(blob), "error": "",
        }
    except (requests.RequestException, OSError, ValueError) as error:
        return {
            **post, "status": "not_downloaded", "workspace_file": "", "bytes": "",
            "pages": "", "sha256": "", "error": f"{type(error).__name__}: {str(error)[:160]}",
        }


def write_table(path, rows):
    with path.open("w", encoding="utf-8-sig", newline="") as file:
        writer = csv.DictWriter(file, fieldnames=rows[0])
        writer.writeheader()
        writer.writerows(rows)


def main():
    truststore.inject_into_ssl()
    targets = read_target_names()
    posts = list(index_posts(targets))
    (HERE / "operator_pdfs").mkdir(exist_ok=True)
    existing = local_pdfs()
    with ThreadPoolExecutor(max_workers=3) as pool:
        rows = list(pool.map(lambda post: fetch(post, existing), posts))
    write_table(HERE / "operator_timetable_sources.csv", rows)
    latest = []
    for name, route_id in sorted(targets.items()):
        schedule_rows = [row for row in rows if name in row["route_names"].split("|")]
        available = [row for row in schedule_rows if row["status"] == "available"]
        newest = max(available, key=lambda row: row["posted"], default=None)
        latest.append({
            "route_id": route_id, "route_name": name, "matching_attachments": len(schedule_rows),
            "verified_pdf_attachments": len(available),
            "latest_posted": newest["posted"] if newest else "",
            "effective_date_from_title": newest["effective_date_from_title"] if newest else "",
            "post_url": newest["post_url"] if newest else "",
            "workspace_file": newest["workspace_file"] if newest else "",
        })
    write_table(HERE / "operator_latest_timetable_by_route.csv", latest)
    print(f"Verified {sum(row['status'] == 'available' for row in rows)}/{len(rows)} attachments; "
          f"{sum(bool(row['workspace_file']) for row in latest)}/{len(latest)} routes have a PDF.")


if __name__ == "__main__":
    main()
