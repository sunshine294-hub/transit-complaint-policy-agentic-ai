"""Download and verify the official Seoul mobility ZIP files for 2026-10-17."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from zipfile import ZipFile

import requests

OUTPUT = Path(__file__).parent
SITE = 'https://data.seoul.go.kr'
ENDPOINT = 'https://datafile.seoul.go.kr/bigfile/iot/inf/nio_download.do?&useCache=false'
FILES = {
    'OA-22657': 'seoul_trans_admdong3_final_20261017.zip',
    'OA-22300': 'seoul_purpose_admdong3_20261017.zip',
}


def download(item):
    dataset, filename = item
    page = f'{SITE}/dataList/{dataset}/F/1/datasetView.do'
    output = OUTPUT / filename
    if output.exists():
        print(f'{output.name}: previously saved', flush=True)
        return
    partial = output.with_suffix('.part')
    with requests.Session() as session:
        response = session.get(page, timeout=30)
        response.raise_for_status()
        expected_link = f"""title="{filename}" onclick="javascript:downloadFile('261017');" """
        if expected_link.rstrip() not in response.text:
            raise ValueError(f'{filename}: target does not match the official listing')
        with session.post(
            ENDPOINT,
            data={'infId': dataset, 'seqNo': '', 'seq': '261017', 'infSeq': '1'},
            headers={'Referer': page, 'Origin': SITE},
            timeout=(20, 90),
            stream=True,
        ) as response:
            response.raise_for_status()
            chunks = response.iter_content(chunk_size=1024 * 1024)
            first = next(chunks, b'')
            if not first.startswith(bytes.fromhex('504b0304')):
                raise ValueError(
                    f'{filename}: {response.status_code} {response.headers.get("Content-Type")}: {first[:800]!r}'
                )
            with partial.open('wb') as stream:
                stream.write(first)
                for chunk in chunks:
                    stream.write(chunk)
    with ZipFile(partial) as archive:
        bad_file = archive.testzip()
        if bad_file:
            raise ValueError(f'{filename}: invalid CRC for {bad_file}')
    partial.replace(output)
    print(f'{output.name}: {output.stat().st_size:,} bytes', flush=True)


if __name__ == '__main__':
    with ThreadPoolExecutor(max_workers=2) as executor:
        list(executor.map(download, FILES.items()))
