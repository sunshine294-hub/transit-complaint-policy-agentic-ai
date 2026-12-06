"""Bounded non-authenticated HEAD / suffix-range probe; no passenger body download."""
from pathlib import Path
from datetime import datetime, timezone
import urllib.request, urllib.error
import hashlib, json, re, struct

BASE = Path(__file__).resolve().parent
LIMIT = 4 * 1024 * 1024

def request(url, method, headers=None):
    req = urllib.request.Request(url, method=method, headers={"User-Agent":"Mozilla/5.0 (public documentation evidence)", **(headers or {})})
    try:
        return urllib.request.urlopen(req, timeout=30)
    except urllib.error.HTTPError as exc:
        return exc

def main():
    run = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    out = BASE / "zip_probe" / run
    out.mkdir(parents=True, exist_ok=True)
    results=[]
    for day, fid in [("2026-11-14",16224),("2026-11-21",16296)]:
        url=f"https://t-data.seoul.go.kr/dataprovide/download.do?id={fid}"
        record={"date":day,"url":url,"collected_utc":datetime.now(timezone.utc).isoformat(),"requests":[]}
        for method, headers in [("HEAD",{}),("GET",{"Range":"bytes=-262144"})]:
            attempt={"method":method,"request_headers":headers}
            try:
                with request(url,method,headers) as response:
                    attempt.update(status=response.status, final_url=response.url, headers={k:v for k,v in response.headers.items() if k.lower() not in ('set-cookie','cookie','authorization','proxy-authorization')})
                    if method == "GET":
                        # A server ignoring Range must never stream the whole archive.
                        cap=LIMIT if response.status==206 else 65536
                        body=response.read(cap+1)
                        attempt["read_limit_exceeded"]=len(body)>cap
                        body=body[:cap]
                        fname=out/f"{day}.{response.status}.bounded.bin"
                        fname.write_bytes(body)
                        attempt.update(body_file=str(fname.relative_to(BASE)),bytes_saved=len(body),sha256=hashlib.sha256(body).hexdigest())
                        if response.status!=206:
                            attempt["range_ignored_or_nonrange_response"]=True
                            attempt["action"]="closed after bounded read; no full archive downloaded"
                        else:
                            cr=response.headers.get("Content-Range","")
                            found=re.fullmatch(r"bytes (\d+)-(\d+)/(\d+)",cr)
                            if found:
                                start,end,total=map(int,found.groups())
                                record["archive_total_bytes"]=total
                                eocd=body.rfind(b"PK\x05\x06")
                                if eocd>=0 and eocd+22<=len(body):
                                    values=struct.unpack_from("<4s4H2IH",body,eocd)
                                    count,size,offset=values[4:7]
                                    record.update(directory_entry_count=count,directory_size=size,directory_offset=offset)
                                    if offset>=start and offset+size<=start+len(body):
                                        pos=offset-start
                                        members=[]
                                        while pos+46<=len(body) and body[pos:pos+4]==b"PK\x01\x02":
                                            fields=struct.unpack_from("<4s6H3I5H2I",body,pos)
                                            n,x,c=fields[10:13]
                                            name=body[pos+46:pos+46+n].decode("utf-8" if fields[3]&2048 else "cp437",errors="replace")
                                            members.append({"name":name,"compressed_bytes":fields[8],"uncompressed_bytes":fields[9],"compression":fields[4],"local_header_offset":fields[16]})
                                            pos+=46+n+x+c
                                        record["members"]=members
                                    else:
                                        record["directory_not_in_suffix"]=True
            except Exception as exc:
                attempt.update(error_type=type(exc).__name__,error=str(exc))
            record["requests"].append(attempt)
        results.append(record)
        print(day,[(r["method"],r.get("status",r.get("error_type"))) for r in record["requests"]])
    target=out/"manifest.json"
    target.write_text(json.dumps({"run_utc":run,"purpose":"metadata-only feasibility check; no passenger-record archive requested in full", "results":results},ensure_ascii=False,indent=2),encoding="utf-8")
    (BASE/"latest_zip_probe.json").write_text(json.dumps({"manifest":str(target.relative_to(BASE))},indent=2),encoding="utf-8")

if __name__=="__main__":
    main()
