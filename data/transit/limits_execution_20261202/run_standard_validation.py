"""Run official portable MobilityData validator on an unchanged feed copy.

Example (sandbox escalation is needed for this environment):
python -X utf8 tmp/gtfs_validator_8/run_validator.py --output data/transit/limits_execution_20261202/gtfs_actual/final
"""
import argparse
import collections
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import uuid

ROOT = Path(__file__).resolve().parents[3]
JAVA = Path('C:/Program Files/Android/Android Studio/jbr/bin/java.exe')
EXPECTED_JAR_SHA = '19293ddd9b6f954f216d4f12054bd8a3232921751c4484339e339764a91000e2'
OFFICIAL_URL = 'https://github.com/MobilityData/gtfs-validator/releases/download/v8.0.1/gtfs-validator-8.0.1-cli.jar'


def sha(file):
    return hashlib.sha256(Path(file).read_bytes()).hexdigest()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--output', required=True)
    args = parser.parse_args()
    target = (ROOT / args.output).resolve()
    target.relative_to(ROOT)
    if target.exists():
        raise RuntimeError('Use a new output directory; existing evidence is preserved')
    jar = ROOT / 'tmp/gtfs_validator_8/gtfs-validator-8.0.1-cli.jar'
    feed = ROOT / 'vulnerability_map/output/gtfs_manse.zip'
    if sha(jar) != EXPECTED_JAR_SHA:
        raise RuntimeError('Official JAR SHA256 mismatch')
    before = sha(feed)
    ascii_root = Path('C:/ProgramData/ESTsoft/ALPDF/CreatorTemp') / ('ManseGtfsValidator_' + uuid.uuid4().hex)
    ascii_root.mkdir()
    shutil.copy2(jar, ascii_root / 'validator.jar')
    shutil.copy2(feed, ascii_root / 'feed.zip')
    if sha(ascii_root / 'feed.zip') != before:
        raise RuntimeError('Feed copy hash mismatch')
    command = [str(JAVA), '-Xmx1g', '-jar', 'validator.jar', '-i', 'feed.zip', '-o', 'report', '-c', 'KR', '-t', '2']
    with (ascii_root / 'validator.log').open('wb') as log:
        process = subprocess.run(command, cwd=ascii_root, stdout=log, stderr=subprocess.STDOUT, timeout=180)
    target.mkdir(parents=True)
    for name in ['report.json', 'report.html', 'system_errors.json']:
        source = ascii_root / 'report' / name
        if source.exists():
            shutil.copy2(source, target / name)
    shutil.copy2(ascii_root / 'validator.log', target / 'validator.log')
    report = json.loads((target / 'report.json').read_text(encoding='utf-8'))
    counts = report['summary']['counts']
    real_validation = counts.get('Routes') == 157 and counts.get('Trips', 0) > 0 and counts.get('Stops', 0) > 0
    totals = {severity: sum(n['totalNotices'] for n in report['notices'] if n['severity'] == severity) for severity in ['ERROR', 'WARNING', 'INFO']}
    manifest = {
        'validatorVersion': '8.0.1', 'officialDownloadUrl': OFFICIAL_URL,
        'jarSha256': sha(jar), 'javaExecutable': str(JAVA), 'workingDirectory': str(ascii_root),
        'command': command, 'exitCode': process.returncode, 'feedPath': str(feed),
        'feedSha256Before': before, 'feedSha256After': sha(feed),
        'feedCopySha256': sha(ascii_root / 'feed.zip'), 'actualFeedParsed': real_validation,
        'counts': counts, 'noticeOccurrenceTotals': totals,
        'noticeCodes': [{'code': n['code'], 'severity': n['severity'], 'totalNotices': n['totalNotices']} for n in report['notices']],
        'reportSha256': sha(target / 'report.json'),
        'limits': ['Schema validation does not verify official timetable status, operational accuracy, completeness of observed trips, or actual journey success.']
    }
    (target / 'manifest.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps(manifest, ensure_ascii=False, indent=2))
    if process.returncode or not real_validation or sha(feed) != before or totals['ERROR']:
        raise RuntimeError('Validator failed, did not parse feed, or source feed changed')


if __name__ == '__main__':
    main()
