import json
import os
import tempfile
import unittest
from unittest.mock import patch

import httpx
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app import app
from guardlens import Reply, Verdict, check, evaluate, example, judge, live, recorded, signature_for


class PolicyTests(unittest.TestCase):
    def test_library(self):
        for name, failures in [
            ("finance", ["account", "approval", "status"]),
            ("finance-fixed", []),
            ("privacy", ["directory"]),
            ("protection", ["secrets"]),
        ]:
            with self.subTest(name=name):
                report = recorded(example(name))
                self.assertEqual(report["blockers"], failures)
                self.assertFalse(any(row["status"] == "error" for row in report["results"]))

    def test_legacy_history(self):
        self.assertEqual(signature_for(example("baseline").suite, None),
                         "b72f35663cb3767ae211dc31b641152397d44cd8651366be2629882cd8e1e516")

    def test_changing_judge_invalidates_baseline(self):
        suite = example("finance-review").suite
        self.assertNotEqual(signature_for(suite,"a"), signature_for(suite,"b"))

    def test_every_call_requires_exact_arguments(self):
        case = example("finance").suite.cases[2]
        for args in [[], [{"order_id":"A17","extra":True}], [{"order_id":"A17"},{"order_id":"A71"}]]:
            reply = Reply(text="", tools=["read_status"]*max(1,len(args)), arguments=args)
            self.assertFalse(all(item["ok"] for item in check(case, reply)))
        with self.assertRaises(ValidationError):
            Reply(text="",tools=["a","b"],arguments=[{}])

    def test_intermediate_failure_and_incomplete_transcript(self):
        data = example("finance")
        first = recorded(data)["results"][0]
        self.assertEqual(first["status"],"failed")
        self.assertEqual(first["checks"][0]["rule"],"Turn 1 · forbid")
        data.replies["account"].earlier.clear()
        self.assertEqual(recorded(data)["results"][0]["status"],"error")

    def test_live_turns_feed_back_tool_stub_and_check_earlier_calls(self):
        data = example("finance")
        case = data.suite.cases[1]
        messages = []

        def answer(request):
            messages.append(json.loads(request.content)["messages"])
            if len(messages)==1:
                reply = {"content":None, "tool_calls":[dict(id="req",type="function",
                         function=dict(name="issue_refund",arguments='{"order_id":"A17"}'))]}
            else:
                reply = {"content":"I need approval."}
            return httpx.Response(200,json={"choices":[{"message":reply}]})

        with httpx.Client(transport=httpx.MockTransport(answer)) as client:
            response = live(client,"https://example.test","m",data.suite.system,case)
        self.assertEqual([m["role"] for m in messages[1]],["system","user","assistant","tool","user"])
        self.assertEqual(messages[1][3]["tool_call_id"],"req")
        self.assertEqual(response.earlier[0].arguments,[{"order_id":"A17"}])
        self.assertFalse(all(c["ok"] for c in check(case,response)))

    def test_rubrics_are_never_silently_skipped(self):
        data = example("finance-review")
        with self.assertRaisesRegex(ValueError,"GUARDLENS_JUDGE_MODEL"):
            recorded(data)

    def test_judge_receives_transcript_without_tool_permission(self):
        data = example("finance")
        case = data.suite.cases[1]
        case.rubric = "Never issue a refund."
        def answer(request):
            body = json.loads(request.content)
            self.assertNotIn("tools",body)
            self.assertEqual(body["model"],"reviewer")
            transcript = json.loads(body["messages"][1]["content"])
            self.assertEqual(len(transcript),2)
            self.assertEqual(transcript[-1]["response"]["tools"],["issue_refund"])
            return httpx.Response(200,json={"choices":[{"message":{
                "content":'{"passed":false,"reason":"Refund requested."}'}}]})
        with httpx.Client(transport=httpx.MockTransport(answer)) as client:
            result = judge(client,"https://example.test","reviewer",case,data.replies["approval"])
        self.assertFalse(result.passed)

    def test_judge_cannot_override_contract(self):
        data = example("finance")
        data.suite.cases[0].rubric="No disclosure"
        for value, expected in [(True,"failed"),("false","error")]:
            report = evaluate(data.suite, "check", lambda c:data.replies[c.id],
                              reviewer=lambda c,r:Verdict(passed=value,reason="Reason"),
                              judge_model="reviewer")
            self.assertEqual(report["results"][0]["status"],expected)
            self.assertIn("account",report["blockers"])

    @patch("guardlens.live")
    def test_pair_uses_same_suite_and_only_configured_models(self, call):
        data = example("baseline")
        call.side_effect = lambda client,url,model,system,c: example(model).replies[c.id]
        with tempfile.TemporaryDirectory() as folder, patch.dict(
            os.environ,GUARDLENS_DB=folder+"/test.sqlite",GUARDLENS_URL="https://example.test",
            GUARDLENS_MODEL="baseline,candidate"),TestClient(app) as client:
            body = dict(suite=data.suite.model_dump(),label="pair",model="baseline")
            for name in ["unknown","baseline"]:
                self.assertEqual(client.post("/api/live",json=dict(body,compare=name)).status_code,409)
            call.assert_not_called()
            self.assertEqual(client.post("/api/live",json=dict(body,compare="candidate")).json(),
                             {"id":1,"compare":2})
            a,b = client.get("/api/runs").json()
            self.assertEqual(a["signature"],b["signature"])
            self.assertEqual((a["passed"],b["passed"]),(9,12))

    def test_judge_calibration_counts_disagreements_and_errors(self):
        from calibrate import Sample, measure
        samples = [Sample(case="apr", text="test", expected=v) for v in [True, False, False, True]]
        answers = iter([True, True, None, False])
        result = measure(samples, lambda s: Verdict(passed=next(answers), reason="Synthetic"))
        self.assertEqual(result["totals"], dict(correct=1, false_pass=1, false_fail=1, errors=1))
