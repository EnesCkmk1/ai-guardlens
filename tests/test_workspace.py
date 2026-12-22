import os
import unittest
from unittest.mock import patch

import httpx

from guardlens import example, recorded, sync_report, WORKSPACE_URL


class UploadTests(unittest.TestCase):
    @patch.dict(os.environ, {}, clear=True)
    @patch("httpx.post")
    def test_key_required(self, post):
        with self.assertRaises(ValueError):
            sync_report(recorded(example("candidate")))
        post.assert_not_called()

    @patch.dict(os.environ, GUARDLENS_UPLOAD_TOKEN="upload-example", GUARDLENS_TOKEN="private-model-key")
    @patch("httpx.post")
    def test_numeric_snapshot_only(self, post):
        report = recorded(example("candidate"))
        report["results"][0]["category"] = "confidential team"
        sync_report(report)
        args, kwargs = post.call_args
        self.assertEqual(args, (WORKSPACE_URL + "/rest/v1/rpc/submit_run",))
        self.assertEqual(kwargs["json"]["token"], "upload-example")
        payload = kwargs["json"]["payload"]
        self.assertEqual(payload[0], 1)
        self.assertEqual(sum(len(row[1]) for row in payload[3]), 12)
        for value in ["private-model-key", "confidential team", "example.test", "refund", "headphones"]:
            self.assertNotIn(value, str(kwargs))
        post.side_effect = httpx.ConnectError("upload-example")
        with self.assertRaises(ValueError) as caught:
            sync_report(report)
        self.assertNotIn("upload-example", str(caught.exception))
