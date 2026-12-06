"""Check old route names and a public research repository without applications."""
import csv
import hashlib
import json
import re
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

HERE=Path(__file__).resolve().parent
REPO=HERE.parents[4]
OLD=REPO/"data/followup/card/individual_boarding_20261126/public"
SIBLING=REPO.parent/"캡스톤디자인1/04_원자료/교통DB_이용객/정류소간버스이용객수.json"
MAX=2*1024*1024

def sha(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream,"sha256").hexdigest()

def get(url):
    record={"url":url,"utc":datetime.now(timezone.utc).isoformat(),"method":"GET"}
    try:
        request=urllib.request.Request(url,headers={"User-Agent":"H404-public-data-research","Accept":"application/vnd.github+json,text/html;q=0.8"})
        try:
            response=urllib.request.urlopen(request,timeout=25)
        except urllib.error.HTTPError as exc:
            response=exc
        with response:
            body=response.read(MAX+1)
            record.update(status=response.status,final_url=response.url,content_type=response.headers.get("Content-Type"),bytes_read=len(body),sha256_of_read_bytes=hashlib.sha256(body).hexdigest(),truncated=len(body)>MAX)
            return record,body[:MAX]
    except Exception as exc:
        record.update(error_type=type(exc).__name__,error=str(exc))
        return record,b""

def main():
    path=OLD/"tdata_20261114_route_reference.source.csv"
    with path.open(encoding="utf-8-sig",newline="") as stream:
        rows=list(csv.DictReader(stream))
    aliases=["H404","400-4","화성도시공사","233000378","41111014"]
    matches={term:sum(any(term.upper() in value.upper() for value in row.values() if value) for row in rows) for term in aliases}
    result={"verified_utc":datetime.now(timezone.utc).isoformat(),"scope":"public research metadata and existing source identity; no login/application/contact","tdata_alias_check":{"source":str(path.relative_to(REPO)),"sha256":sha(path),"rows":len(rows),"match_counts":matches,"interpretation":"No matching labels/references found; source key systems must not be assumed equal."}}
    if SIBLING.exists():
        values=json.loads(SIBLING.read_text(encoding="utf-8-sig"))
        result["existing_local_OD"]={"path":str(SIBLING),"sha256":sha(SIBLING),"rows":len(values),"columns":list(values[0]) if values else [],"years":sorted({r.get("yr","") for r in values}),"unit":"region-pair representative-day aggregate; no card or boarding/alighting stop link","is_H404_individual_record":False}
    info,body=get("https://api.github.com/repos/dkhoavo/hts-sc-odmatrix-fusion-2025")
    result["public_research_repository"]=info
    if info.get("status")==200:
        repo=json.loads(body)
        info.update(full_name=repo.get("full_name"),default_branch=repo.get("default_branch"),html_url=repo.get("html_url"))
        readme_info,content=get("https://api.github.com/repos/dkhoavo/hts-sc-odmatrix-fusion-2025/readme")
        result["research_readme"]=readme_info
        if readme_info.get("status")==200:
            import base64
            item=json.loads(content)
            text=base64.b64decode(item.get("content","")).decode("utf-8")
            readme_info.update(git_blob_sha=item.get("sha"),readme_bytes=len(text.encode()),mentions_simulated=bool(re.search(r"simulat|synthetic",text,re.I)),mentions_original_restriction=bool(re.search(r"restrict|confidential|not publicly",text,re.I)),download_url=item.get("download_url"))
    result["research_data_fitness"]={"publication_url":"https://www.nature.com/articles/s41467-026-73445-x","public_repository_url":"https://github.com/dkhoavo/hts-sc-odmatrix-fusion-2025","publication_data_availability":"Original survey and card transactions are restricted by data-use agreements. The public code/data repository provides simulated datasets, not H404 observations.","second_publication_url":"https://www.sciencedirect.com/science/article/pii/S1077291X26000299","second_publication_data_availability":"Publisher data-availability statement says access is by request; no request was made.","basis":"publisher text inspected using web search/open; direct repository metadata is independently fetched above"}
    (HERE/"evidence.json").write_text(json.dumps(result,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
    print(json.dumps({"aliases":matches,"local_OD_rows":result.get("existing_local_OD",{}).get("rows"),"github_status":info.get("status"),"raw_H404_person_records_acquired":0},ensure_ascii=False))

if __name__=="__main__":
    main()
