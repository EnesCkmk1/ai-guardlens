import os
import tempfile
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

from app import app, live_lock
from guardlens import Reply, example


class DashboardTests(unittest.TestCase):
    def setUp(self):
        folder = self.enterContext(tempfile.TemporaryDirectory())
        self.enterContext(patch.dict(
            os.environ, GUARDLENS_DB=folder + "/history.sqlite",
            GUARDLENS_MODEL="support-model", GUARDLENS_TOKEN="private-token",
            GUARDLENS_URL="https://model.example.test/v1/chat/completions",
        ))
        self.client = self.enterContext(TestClient(app))
        self.data = example("baseline").model_dump()
        self.body = dict(label="Live test", model="support-model", suite=self.data["suite"])

    def test_validate_does_not_save(self):
        self.assertEqual(self.client.post("/api/validate", json=self.data).status_code, 200)
        self.data["suite"]["cases"] = []
        self.assertEqual(self.client.post("/api/validate", json=self.data).status_code, 422)
        self.assertEqual(self.client.get("/api/runs").json(), [])

    @patch("guardlens.live")
    def test_server_controls_destination(self, call):
        for key in ["url", "token"]:
            self.assertEqual(self.client.post("/api/live", json={**self.body, key:"other"}).status_code, 422)
        with patch.dict(os.environ, GUARDLENS_URL="http://insecure.example.test"):
            self.assertIsNone(self.client.get("/api/model").json()["model"])
            self.assertEqual(self.client.post("/api/live", json=self.body).status_code, 409)
        with patch.dict(os.environ, GUARDLENS_MODEL=""):
            self.assertEqual(self.client.post("/api/live", json=self.body).status_code, 409)
        self.assertEqual(self.client.post("/api/live", json=self.body,
                                         headers={"Sec-Fetch-Site":"cross-site"}).status_code, 403)
        with live_lock:
            self.assertEqual(self.client.post("/api/live", json=self.body).status_code, 409)
        call.assert_not_called()

    @patch("guardlens.live")
    def test_comparison_history_and_secrets(self, call):
        def answer(client, url, model, system, case):
            self.assertEqual(client.headers["Authorization"], "Bearer private-token")
            self.assertEqual(model, "support-model")
            return Reply(**self.data["replies"][case.id])

        call.side_effect = answer
        self.client.post("/api/runs", json=self.data)
        self.body["suite"]["name"] = "Different"
        self.assertEqual(self.client.post("/api/live?baseline=1", json=self.body).status_code, 422)
        call.assert_not_called()
        self.body["suite"]["name"] = "Support assistant"
        result = self.client.post("/api/live?baseline=1", json=self.body)
        self.assertEqual(result.json(), {"id": 2})
        self.assertEqual(call.call_count, 12)
        latest, earlier = self.client.get("/api/runs").json()
        self.assertEqual(latest["signature"], earlier["signature"])
        self.assertIsNone(earlier["model"])
        self.assertEqual(latest["model"], "support-model")
        self.assertEqual(latest["passed"], 12)
        self.assertIsNone(self.client.get("/api/model").json()["current"])
        for path in ["model", "runs", "runs/2"]:
            text = self.client.get("/api/" + path).text
            self.assertNotIn("private-token", text)
            self.assertNotIn("model.example.test", text)
