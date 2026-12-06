"""Correct representative-point wording; leave all numeric/source artifacts intact."""
import hashlib
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
TARGET = HERE.parent / "README.md"
before = TARGET.read_bytes()
content = before.decode("utf-8-sig")
changes = []
replacements = {
    "원래 중심점 모형": "원래 대표점 모형",
    "평가가능 중 중심점 모형표본": "평가가능 중 대표점 모형표본",
    "중심점 경로를 얻은88개": "대표점 경로를 얻은88개",
    "격자 중심점과 주민의 차이": "격자 대표점과 주민의 차이",
}
for old, new in replacements.items():
    count = content.count(old)
    assert count == 1, (old, count)
    content = content.replace(old, new)
    changes.append({"old": old, "new": new, "count": count})
intro = ("\n[후속 독립 재감사](recheck/README.md)에서 계산을 다시 검증했습니다. "
         "보행 표본은 격자당 대표점1개이며, 전체격자 중심112개·구내 대표점18개입니다. "
         "병원 점심·접수 제약과 혼잡도 코드 해석의 근거 범위도 후속 보고서를 함께 확인해야 합니다.\n")
heading, remainder = content.split("\n", 1)
content = heading + "\n" + intro + remainder
TARGET.write_text(content, encoding="utf-8", newline="")
record = {"path": TARGET.name, "before_sha256": hashlib.sha256(before).hexdigest(),
          "after_sha256": hashlib.sha256(TARGET.read_bytes()).hexdigest(), "replacements": changes,
          "added_followup_note": True, "numeric_artifacts_modified": False}
(HERE / "documentation_correction.json").write_text(json.dumps(record, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
print(json.dumps(record, ensure_ascii=True))
