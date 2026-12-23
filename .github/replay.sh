set -euo pipefail
work=$(mktemp -d "$RUNNER_TEMP/guardlens.XXXXXXXX")
python -I -m venv "$work/venv"
bin="$work/venv/bin"
"$bin/python" -I -m pip install --disable-pip-version-check --quiet "$GITHUB_ACTION_PATH"
args=()
if [[ -n "$GL_BASELINE" ]]; then args+=("--baseline=$GL_BASELINE"); fi
if [[ -n "$GL_GATE" ]]; then args+=("--gate=$GL_GATE"); fi
status=0
"$bin/python" -I -m guardlens "--replay=$GL_REPLIES" "${args[@]}" \
  --summary "$GITHUB_STEP_SUMMARY" --out "$work/report.json" -- "$GL_SUITE" || status=$?
if (( status > 1 )); then exit "$status"; fi
"$bin/python" -I - "$work/report.json" >> "$GITHUB_OUTPUT" <<'PY'
import json
import sys
from guardlens import release_blocked
with open(sys.argv[1]) as f:
    report = json.load(f)
print("report=" + sys.argv[1])
print("score=", report["security"]["score"], sep="")
print("blocked=", str(release_blocked(report)).lower(), sep="")
print("regressions=", sum(row["regression"] for row in report["results"]), sep="")
PY
exit "$status"
