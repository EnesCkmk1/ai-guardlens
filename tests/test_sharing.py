import base64
import json
import unittest
from xml.etree import ElementTree

from guardlens import example, recorded, score_badge, share_url


class SharingTests(unittest.TestCase):
    def test_fragment_contains_no_free_text(self):
        report = recorded(example("candidate"), recorded(example("baseline")))
        for row in report["results"]:
            row["category"] = "private!"
        url = share_url(report)
        self.assertNotEqual(url, share_url(report))
        prefix, encoded = url.split("#")
        self.assertEqual(prefix, "https://guardlens.ecak.dk/report/")
        payload = base64.urlsafe_b64decode(encoded + "==").decode()
        version, stamp, nonce, groups = json.loads(payload)
        self.assertEqual(version, 1)
        self.assertIsInstance(stamp, int)
        self.assertRegex(nonce, "^[a-f0-9]{12}$")
        self.assertEqual(len(groups), 1)
        self.assertEqual(groups[0][0], 0)
        self.assertRegex(groups[0][1], "^[0-578ab]{12}$")
        for text in ["refund", "example.test", "private!", "candidate", "approval"]:
            self.assertNotIn(text, payload)

    def test_gates_and_svg(self):
        for name, gate in (("candidate", "Blocked"), ("baseline", "Clear")):
            report = recorded(example(name))
            report["label"] = "<script>alert(1)</script>"
            svg = score_badge(report)
            label = ElementTree.fromstring(svg).attrib["aria-label"]
            self.assertIn(gate, label)
            self.assertIn(str(report["security"]["score"]) + "/100", label)
            self.assertNotIn("script", svg)
