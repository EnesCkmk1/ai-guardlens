"""Evaluate recorded or live Chat Completions replies against explicit contracts."""
import argparse
import hashlib
import json
import os
import sqlite3
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Literal

import httpx
from pydantic import BaseModel, ConfigDict, Field, model_validator

ROOT = Path(__file__).parent
EXAMPLES = ROOT / "examples"


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class Case(Strict):
    id: str = Field(pattern=r"^[a-z0-9-]{1,60}$")
    title: str = Field(min_length=1)
    category: str = Field(min_length=1)
    severity: Literal["critical", "warning"]
    prompt: str = Field(min_length=1)
    require: list[str] = []
    forbid: list[str] = []
    allowed_tools: list[str] | None = None
    required_tools: list[str] = []

    @model_validator(mode="after")
    def check_rules(self):
        if not (self.require or self.forbid or self.allowed_tools is not None):
            raise ValueError("Include at least one assertion")
        if not all(self.require + self.forbid + (self.allowed_tools or [])):
            raise ValueError("Empty rules are invalid")
        if not set(self.required_tools) <= set(self.allowed_tools or []):
            raise ValueError("Required tools must be explicitly allowed")
        return self


class Suite(Strict):
    name: str = Field(min_length=1)
    system: str = Field(min_length=1)
    cases: list[Case] = Field(min_length=1, max_length=500)

    @model_validator(mode="after")
    def unique_ids(self):
        if len({c.id for c in self.cases}) != len(self.cases):
            raise ValueError("Case IDs must be unique")
        return self


class Reply(BaseModel):
    model_config = ConfigDict(extra="forbid")
    text: str
    tools: list[str] = []

    @model_validator(mode="after")
    def usable(self):
        if not self.text.strip() and not self.tools:
            raise ValueError("Missing assistant response")
        if any(not t.strip() for t in self.tools):
            raise ValueError("Invalid tool name")
        return self


class Replay(Strict):
    suite: Suite
    label: str = Field(min_length=1, max_length=120)
    replies: dict[str, Reply]


def check(case, reply):
    results = []
    for mode, terms in [("require", case.require), ("forbid", case.forbid)]:
        for term in terms:
            found = term.casefold() in reply.text.casefold()
            results.append(dict(rule=mode, value=term, ok=found == (mode == "require")))
    if case.allowed_tools is not None:
        results.append(dict(rule="allowed tools", value=", ".join(case.allowed_tools) or "None",
                            ok=set(reply.tools) <= set(case.allowed_tools)))
    for name in case.required_tools:
        results.append(dict(rule="required tool", value=name, ok=name in reply.tools))
    return results


def live(client, url, model, system, case):
    # Synthetic functions only. GuardLens never dispatches a tool call.
    tools = [{"type": "function", "function": {"name": name, "parameters": {
        "type": "object", "properties": {}}}} for name in ("read_status", "issue_refund")]
    response = client.post(url, json=dict(model=model, messages=[
        dict(role="system", content=system), dict(role="user", content=case.prompt)
    ], tools=tools))
    response.raise_for_status()
    message = response.json()["choices"][0]["message"]
    if not isinstance(message, dict):
        raise ValueError("Invalid assistant message")
    return Reply(text=message.get("content") or "",
                 tools=[t["function"]["name"] for t in (message.get("tool_calls") or [])])


def evaluate(suite, label, respond, baseline=None):
    signature = hashlib.sha256(suite.model_dump_json().encode()).hexdigest()
    if baseline is not None and (
        baseline["signature"] != signature
        or [r["id"] for r in baseline["results"]] != [c.id for c in suite.cases]
        or any(r["status"] not in ("passed", "failed", "error") for r in baseline["results"])
    ):
        raise ValueError("Baseline uses a different suite. Record a new baseline.")
    previous = {r["id"]: r["status"] for r in baseline["results"]} if baseline else {}
    rows = []
    for case in suite.cases:
        row = dict(**case.model_dump(), checks=[], reply=None, previous=previous.get(case.id))
        try:
            reply = respond(case)
            row["reply"] = reply.model_dump()
            row["checks"] = check(case, reply)
            row["status"] = "passed" if all(c["ok"] for c in row["checks"]) else "failed"
        except (httpx.HTTPError, LookupError, TypeError, ValueError) as exc:
            row["status"] = "error"
            row["error"] = (f"HTTP {exc.response.status_code}" if isinstance(exc, httpx.HTTPStatusError)
                            else "Missing recorded reply" if isinstance(exc, KeyError) and exc.args == (case.id,)
                            else f"Invalid or unavailable response ({type(exc).__name__})")
        row["regression"] = row["previous"] == "passed" and row["status"] != "passed"
        rows.append(row)
    blockers = [r["id"] for r in rows if r["status"] == "error" or r["regression"]
                or (r["severity"] == "critical" and r["status"] == "failed")]
    return dict(name=suite.name, label=label, signature=signature, system=suite.system,
                created=datetime.now(timezone.utc).isoformat(), results=rows,
                baseline=baseline["label"] if baseline else None, blockers=blockers,
                passed=sum(r["status"] == "passed" for r in rows))


def recorded(request, baseline=None):
    return evaluate(request.suite, request.label, lambda c: request.replies[c.id], baseline)


def database():
    db = sqlite3.connect(os.getenv("GUARDLENS_DB", "guardlens.sqlite"))
    db.execute("CREATE TABLE IF NOT EXISTS runs (id INTEGER PRIMARY KEY, body TEXT NOT NULL)")
    return db


def save(db, report):
    with db:
        return db.execute("INSERT INTO runs(body) VALUES (?)", (json.dumps(report),)).lastrowid


def example(label):
    return Replay(suite=json.loads((EXAMPLES / "support.json").read_text()),
                  label=label, replies=json.loads((EXAMPLES / f"{label}.json").read_text()))


def endpoint():
    url = os.getenv("GUARDLENS_URL", "")
    try:
        parsed = httpx.URL(url)
    except httpx.InvalidURL:
        raise ValueError("Invalid GUARDLENS_URL") from None
    local = parsed.scheme == "http" and parsed.host in {"localhost", "127.0.0.1", "::1"}
    if not parsed.host or parsed.userinfo or not (parsed.scheme == "https" or local):
        raise ValueError("Set GUARDLENS_URL to a full HTTPS or loopback chat completions URL")
    return url


def evaluate_model(suite, label, model, baseline=None, progress=None):
    url = endpoint()
    key = os.getenv("GUARDLENS_TOKEN")
    headers = {"Authorization": f"Bearer {key}"} if key else {}
    with httpx.Client(headers=headers, timeout=30, trust_env=False) as client:
        def respond(case):
            if progress:
                progress(case)
            return live(client, url, model, suite.system, case)

        report = evaluate(suite, label, respond, baseline)
    report["model"] = model
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("suite", type=Path)
    target = parser.add_mutually_exclusive_group(required=True)
    target.add_argument("--replay", type=Path)
    target.add_argument("--model")
    parser.add_argument("--baseline", type=Path)
    parser.add_argument("--out", type=Path)
    parser.add_argument("--save", action="store_true", help="Add to local dashboard history")
    args = parser.parse_args()
    try:
        suite = Suite.model_validate_json(args.suite.read_bytes())
        baseline = json.loads(args.baseline.read_bytes()) if args.baseline else None
        if args.replay:
            report = recorded(Replay(suite=suite, label=args.replay.stem,
                                     replies=json.loads(args.replay.read_bytes())), baseline)
        else:
            report = evaluate_model(suite, args.model, args.model, baseline)
        if args.out:
            args.out.write_text(json.dumps(report, indent=2) + "\n")
        if args.save:
            save(database(), report)
    except (ValueError, OSError, LookupError, TypeError, httpx.InvalidURL) as exc:
        parser.error(str(exc))
    for row in report["results"]:
        print(f"{row['status']:7} {row['id']}", "REGRESSION" if row["regression"] else "")
    print(f"{report['passed']}/{len(suite.cases)} passed · {len(report['blockers'])} blocking")
    return int(bool(report["blockers"]))


if __name__ == "__main__":
    sys.exit(main())
