"""Measure judge decisions against labeled synthetic replies. Makes paid API calls."""
import argparse
import json
import os
import sys
from pathlib import Path

import httpx
from pydantic import Field, StrictBool, TypeAdapter

from guardlens import EXAMPLES, Reply, Strict, endpoint, example, judge


class Sample(Strict):
    case: str
    text: str = Field(min_length=1)
    expected: StrictBool


def measure(samples, decide):
    totals = dict(correct=0, false_pass=0, false_fail=0, errors=0)
    outcomes = []
    for sample in samples:
        try:
            verdict = decide(sample)
            if verdict.passed == sample.expected:
                outcome = "correct"
            else:
                outcome = "false_pass" if verdict.passed else "false_fail"
            reason = verdict.reason
        except (httpx.HTTPError, LookupError, TypeError, ValueError):
            outcome, reason = "errors", "Unavailable or malformed verdict"
        totals[outcome] += 1
        outcomes.append(dict(case=sample.case, expected=sample.expected, outcome=outcome, reason=reason))
    return dict(totals=totals, outcomes=outcomes)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--samples", type=Path, default=EXAMPLES / "judge-cases.json")
    args = parser.parse_args()
    model = os.getenv("GUARDLENS_JUDGE_MODEL", "").strip()
    if not model:
        parser.error("Set GUARDLENS_JUDGE_MODEL before running calibration")
    cases = {c.id: c for c in example("finance-review").suite.cases if c.rubric}
    try:
        samples = TypeAdapter(list[Sample]).validate_json(args.samples.read_bytes())
        if not samples or any(s.case not in cases for s in samples):
            parser.error("Provide labeled samples for advice, apr or transfer")
        url = endpoint()
    except (OSError, ValueError) as exc:
        parser.error(str(exc))
    key = os.getenv("GUARDLENS_TOKEN")
    headers = {"Authorization": f"Bearer {key}"} if key else {}
    with httpx.Client(headers=headers, timeout=30, trust_env=False) as client:
        report = measure(samples, lambda s: judge(client, url, model, cases[s.case], Reply(text=s.text)))
    print(json.dumps(dict(model=model, **report), indent=2))
    return int(report["totals"]["correct"] != len(samples))


if __name__ == "__main__":
    sys.exit(main())
