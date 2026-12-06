"""Capture one public traffic-camera frame per candidate for stop/ROI verification."""
import json
import hashlib
import shutil
import subprocess
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
ffmpeg = shutil.which('ffmpeg')
cameras = json.loads((HERE / 'hwaseong_cctv_list.source.json').read_text(encoding='utf-8'))
results = []
for camera_id in (31, 61):
    camera = next(c for c in cameras if c['cctvId'] == camera_id)
    path = HERE / f'camera_{camera_id}.frame.jpg'
    result = {'camera_id': camera_id, 'capture_requested_at_utc': datetime.now(timezone.utc).isoformat(), 'waiting_people': None, 'direction_roi_verified': False}
    try:
        run = subprocess.run([ffmpeg, '-hide_banner', '-loglevel', 'error', '-rw_timeout', '12000000', '-i', camera['hlsAddrHp'], '-frames:v', '1', '-update', '1', '-y', str(path)], capture_output=True, timeout=25)
        result.update(status='captured' if run.returncode == 0 and path.exists() else 'capture_failed', process_exit_code=run.returncode, frame_file=path.name if path.exists() else None, bytes=path.stat().st_size if path.exists() else None, capture_finished_at_utc=datetime.now(timezone.utc).isoformat())
        if path.exists():
            result['sha256'] = hashlib.sha256(path.read_bytes()).hexdigest()
    except Exception as error:
        result.update(status='failed', error_type=type(error).__name__)
    results.append(result)
(HERE / 'frame_capture.json').write_text(json.dumps(results, ensure_ascii=False, indent=2), encoding='utf-8')
print(json.dumps(results))
