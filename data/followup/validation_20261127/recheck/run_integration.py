"""Rerun the existing integration verifier without overwriting its earlier report."""
import contextlib
import hashlib
import io
import json
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
ORIGINAL = HERE.parent / "verify_all.py"
original = ORIGINAL.read_bytes()
text = original.decode("utf-8-sig")
old = '"integration_verification.json"'
new = '"recheck/integration_reexecution.json"'
assert text.count(old) == 1
modified = text.replace(old, new)
capture = io.StringIO()
with contextlib.redirect_stdout(capture):
    exec(compile(modified, str(ORIGINAL), "exec"), {"__name__": "__main__", "__file__": str(ORIGINAL)})
assert ORIGINAL.read_bytes() == original
result = json.loads((HERE / "integration_reexecution.json").read_text(encoding="utf-8"))
record = {
    "executed_at_utc": datetime.now(timezone.utc).isoformat(),
    "original_script_sha256": hashlib.sha256(original).hexdigest(),
    "patch": {"original_output_literal": old, "new_output_literal": new, "replacement_count": 1},
    "status": result["status"],
    "original_script_unchanged": True,
    "stdout": capture.getvalue(),
}
(HERE / "integration_execution_record.json").write_text(json.dumps(record, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
print(json.dumps({key: value for key, value in record.items() if key != "stdout"}, ensure_ascii=True))
