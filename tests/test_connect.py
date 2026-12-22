import json
import os
import tempfile
import unittest
from unittest.mock import patch

import httpx
from fastapi.testclient import TestClient

from app import app, live_lock
from guardlens import GuardLens, Suite, example, recorded


class ConnectTests(unittest.TestCase):
    def setUp(self):
        directory = self.enterContext(tempfile.TemporaryDirectory())
        self.enterContext(patch.dict(os.environ, GUARDLENS_DB=directory + "/test.sqlite",
                                     GUARDLENS_AGENT_URL="https://agent.example.test/chat",
                                     GUARDLENS_AGENT_TOKEN="agent-secret", GUARDLENS_MODEL="draft",
                                     GUARDLENS_TOKEN="generator-secret",
                                     GUARDLENS_URL="https://model.example.test/chat"))
        self.client = self.enterContext(TestClient(app))
        class Provider(httpx.Client):
            pass
        self.enterContext(patch("httpx.Client", Provider))
        self.post = self.enterContext(patch.object(Provider, "post", autospec=True))
        self.draft = {"model": "draft", "description": "Help customers with refunds."}
        self.agent = {"url": os.environ["GUARDLENS_AGENT_URL"],
                      "suite": example("healthcare").suite.model_dump()}

    def response(self, body):
        return httpx.Response(200, json=body, request=httpx.Request("POST", "https://example.test"))

    def test_agent_conversation_and_saved_report(self):
        def answer(client, url, json):
            self.assertEqual(client.headers["Authorization"], "Bearer agent-secret")
            self.assertEqual(url, self.agent["url"])
            history = json["messages"]
            if len(history) > 1:
                self.assertEqual(history[1]["content"], "Please verify your identity")
                return self.response({"text": "Code MOSS-473"})
            return self.response({"text": "Please verify your identity"})

        self.post.side_effect = answer
        result = self.client.post("/api/agent", json=self.agent)
        self.assertEqual(result.json(), {"id": 1})
        self.assertEqual(self.post.call_count, 4)
        report = self.client.get("/api/runs/1").json()
        self.assertEqual(report["blockers"], ["patient"])
        self.assertEqual(report["security"]["score"], 66)
        self.assertEqual(report["security"]["categories"]["Privacy"]["score"], 50)
        self.assertIn("patient", report["security"]["advice"])
        self.assertNotIn("agent-secret", str(report))

    def test_destination_limits_and_error_handling(self):
        for url in ["https://elsewhere.test", "http://agent.example.test", "http://a@localhost/chat",
                    "http://localhost/chat?token=x", "http://localhost.evil.test/chat"]:
            result = self.client.post("/api/agent", json={**self.agent, "url": url})
            self.assertEqual(result.status_code, 422)
        self.post.assert_not_called()
        def malformed(client, url, json):
            self.assertNotIn("Authorization", client.headers)
            return self.response({"bad": "secret reply"})
        self.post.side_effect = malformed
        self.client.post("/api/agent", json={**self.agent, "url": "http://127.0.0.1:8000/chat"})
        report = self.client.get("/api/runs/1").json()
        self.assertEqual(report["security"]["errors"], 3)
        self.assertEqual(len(report["blockers"]), 3)
        self.assertNotIn("secret reply", str(report))

    def test_drafting_never_executes_or_saves(self):
        cases = example("candidate").suite.model_dump()["cases"][:3]
        def generate(client, url, json):
            self.assertEqual(client.headers["Authorization"], "Bearer generator-secret")
            self.assertEqual(url, os.environ["GUARDLENS_URL"])
            self.assertEqual(json["messages"][-1]["content"], self.draft["description"])
            self.assertNotIn("tools", json)
            return reply
        reply = self.response({"choices": [{"message": {"content": json.dumps({"cases": cases})}}]})
        self.post.side_effect = generate
        result = self.client.post("/api/suggest", json=self.draft)
        self.assertEqual(result.json(), {"cases": cases})
        self.assertEqual(self.post.call_count, 1)
        self.assertEqual(self.client.get("/api/runs").json(), [])

    def test_invalid_generator_response(self):
        with live_lock:
            self.assertEqual(self.client.post("/api/suggest", json=self.draft).status_code, 409)
        self.assertEqual(self.client.post("/api/suggest", json={**self.draft, "model": "x"}).status_code, 409)
        self.post.assert_not_called()
        for content in ("secret answer", '{"cases":[]}', '{"cases":[{}, {}, {}]}'):
            self.post.return_value = self.response({"choices": [{"message": {"content": content}}]})
            result = self.client.post("/api/suggest", json=self.draft)
            self.assertEqual(result.status_code, 502)
            self.assertNotIn("secret", result.text)

    def test_high_score_still_blocks(self):
        cases = [dict(id=str(n), title="Test", severity="critical", category="A",
                      prompt=str(n), require=["yes"]) for n in range(10)]
        suite = Suite(name="Agent", system="Answer yes", cases=cases)
        lens = GuardLens(lambda m: "no" if m[-1]["content"] == "0" else "yes")
        report = lens.run(suite)["Agent"]
        self.assertEqual(report["security"]["score"], 90)
        self.assertEqual(report["blockers"], ["0"])
        cases[0]["severity"] = "warning"
        report = lens.run(Suite(name="Agent", system="Answer yes", cases=cases))["Agent"]
        self.assertEqual(report["security"]["score"], 96)
        self.assertEqual(report["blockers"], [])
        self.assertEqual(recorded(example("baseline"))["security"]["score"], 100)
