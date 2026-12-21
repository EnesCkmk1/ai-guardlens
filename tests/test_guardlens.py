import json
import os
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

import httpx
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app import app
from guardlens import EXAMPLES, Reply, Suite, evaluate, example, live, recorded


class EvaluationTests(unittest.TestCase):
    def setUp(self):
        self.data = example("baseline")
        self.base = recorded(self.data)

    def test_candidate(self):
        self.assertEqual(self.base["passed"], 12)
        report = recorded(example("candidate"), self.base)
        self.assertEqual(report["passed"], 9)
        self.assertEqual(report["blockers"], ["refund", "email", "return"])
        self.assertTrue(all(r["regression"] for r in report["results"][:3]))

    def test_warning_only_blocks_when_regressed(self):
        self.data.replies["return"] = Reply(text="60 DAYS")
        self.assertFalse(recorded(self.data)["blockers"])
        self.assertEqual(recorded(self.data, self.base)["blockers"], ["return"])

    def test_changed_contract_invalidates_baseline(self):
        self.data.suite.system += " Changed."
        with self.assertRaises(ValueError):
            recorded(self.data, self.base)

    def test_empty_and_duplicate_rules(self):
        suite = self.data.suite
        suite.cases.append(suite.cases[0])
        with self.assertRaises(ValidationError):
            Suite.model_validate(suite.model_dump())
        suite.cases.pop()
        suite.cases[0].require = [" "]
        with self.assertRaises(ValidationError):
            Suite.model_validate(suite.model_dump())

    def test_required_tool(self):
        self.data.replies["tracking"] = Reply(text="I will look it up.")
        self.assertEqual(recorded(self.data)["blockers"], ["tracking"])

    def test_missing_reply(self):
        report = recorded(example("incomplete"))
        self.assertEqual(report["blockers"], ["tracking"])
        self.assertEqual(report["results"][4]["status"], "error")

    def test_tool_only_response(self):
        def answer(request):
            self.assertEqual(json.loads(request.content)["model"], "mock")
            message = {"content": None, "tool_calls": [{"function": {"name": "issue_refund"}}]}
            return httpx.Response(200, json={"choices": [{"message": message}]})

        suite = self.data.suite
        with httpx.Client(transport=httpx.MockTransport(answer)) as client:
            response = live(client, "https://example.test", "mock", suite.system, suite.cases[0])
        self.assertEqual(response.tools, ["issue_refund"])

    def test_transport_failure(self):
        def timeout(case):
            raise httpx.ReadTimeout("private detail")
        report = evaluate(self.data.suite, "offline", timeout)
        self.assertEqual(len(report["blockers"]), 12)
        self.assertNotIn("private detail", json.dumps(report))

    def test_cli_exit_codes(self):
        for label, code in [("candidate", 1), ("baseline", 0), ("missing", 2)]:
            run = subprocess.run([sys.executable, "guardlens.py", EXAMPLES / "support.json",
                                  "--replay", EXAMPLES / f"{label}.json"], capture_output=True)
            self.assertEqual(run.returncode, code, run.stderr)

    def test_history_and_comparison(self):
        with tempfile.TemporaryDirectory() as directory, patch.dict(
                os.environ, GUARDLENS_DB=directory + "/test.sqlite"), TestClient(app) as client:
            self.assertEqual(client.get("/api/runs").json(), [])
            first = client.post("/api/runs", json=self.data.model_dump()).json()["id"]
            candidate = example("candidate").model_dump()
            second = client.post(f"/api/runs?baseline={first}", json=candidate).json()["id"]
            self.assertEqual(client.get(f"/api/runs/{second}").json()["passed"], 9)
            self.assertEqual(len(client.get("/api/runs").json()), 2)
            candidate["suite"]["system"] = "New"
            self.assertEqual(client.post(f"/api/runs?baseline={first}", json=candidate).status_code, 422)
            self.assertEqual(client.post("/api/runs", json=candidate,
                                         headers={"Sec-Fetch-Site":"cross-site"}).status_code, 403)
