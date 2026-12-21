import os
import unittest
from unittest.mock import patch

import httpx

from build_demo import scenarios
from guardlens import Meter, example, github_summary, recorded


class ReleaseTests(unittest.TestCase):
    def test_demo_corrections(self):
        for pack in scenarios().values():
            for mask, run in enumerate(pack["variants"]):
                self.assertEqual(len(run["results"])-run["passed"], len(pack["fixes"])-mask.bit_count())
                self.assertEqual(run["signature"], pack["base"]["signature"])
                self.assertEqual(bool(run["blockers"]), mask < len(pack["variants"])-1)

    def test_summary_excludes_transcript_and_untrusted_labels(self):
        result = recorded(example("candidate"))
        result["label"] = "@someone"
        summary = github_summary(result)
        self.assertIn("9/12 passed", summary)
        self.assertIn("refund", summary)
        self.assertNotIn("@", summary)
        self.assertNotIn("headphones", summary)

    @patch.dict(os.environ, GUARDLENS_PRICES='{"m":{"input":2,"output":4}}')
    def test_meter_prices_unknown_usage_and_latency(self):
        meter = Meter()
        meter.case = "example"
        with httpx.Client(transport=httpx.MockTransport(lambda req: httpx.Response(
            200,json={"usage":{"prompt_tokens":100,"completion_tokens":25}})),
            event_hooks={"request":[meter.start],"response":[meter.finish]}) as client:
            client.post("https://example.test",json={"model":"m"})
            self.assertEqual(meter.summary()["tokens"],125)
            self.assertAlmostEqual(meter.summary()["usd"],0.0003)
            meter.case = "other"
            client.post("https://example.test",json={"model":"unpriced"})
        self.assertEqual(meter.summary()["requests"],2)
        self.assertIsNone(meter.summary()["usd"])
        self.assertEqual(meter.summary("example")["input_tokens"],100)
        self.assertGreaterEqual(meter.summary()["p95_ms"],0)
        meter.start(httpx.Request("POST","https://example.test",json={"model":"m"}))
        meter.close_pending()
        self.assertIsNone(meter.summary()["tokens"])
