"""Combine independent evaluations into one small, text-free Actions output."""
import json
import os
import sys
from pathlib import Path

from guardlens import security_score, share_url

reports = [json.loads(Path(path).read_bytes()) for path in sys.argv[1:]]
rows = [r for report in reports for r in report["results"]]
score = security_score(rows)
data = dict(score=score["score"], passed=score["passed"], total=len(rows),
            critical=score["critical"], errors=score["errors"],
            regressions=sum(r["regression"] for r in rows),
            blockers=sum(len(report["blockers"]) for report in reports),
            url=share_url({"results": rows, "created": reports[-1]["created"]}))
with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as output:
    print("metrics=" + json.dumps(data, separators=(",", ":")), file=output)
sys.exit(int(bool(data["blockers"])))
