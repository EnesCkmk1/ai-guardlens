"""Release policy contracts shared by dashboard exports and CI."""
import json
import sys
import tempfile
import unittest
from contextlib import redirect_stdout
from io import StringIO
from pathlib import Path
from unittest.mock import patch

from guardlens import EXAMPLES, ReleaseGate, example, github_summary, main, recorded, release_blocked, score_badge, share_url


class GateTests(unittest.TestCase):
    def test_stricter_gate_can_block_without_case_failures(self):
        clean = recorded(example("baseline"))
        policy = ReleaseGate(require_baseline=True)
        result = policy.apply(clean)
        self.assertFalse(release_blocked(clean))
        self.assertTrue(release_blocked(result))
        self.assertEqual(result["blockers"], [])
        self.assertEqual(result["gate_failures"], ["Baseline required"])
        self.assertIn("Blocked", score_badge(result))
        self.assertIn("Baseline required", github_summary(result))
        with self.assertRaises(ValueError):
            share_url(result)
        self.assertFalse(release_blocked(policy.apply(recorded(example("baseline"), clean))))

    def test_thresholds_are_inclusive_and_never_relax_defaults(self):
        report = recorded(example("candidate"))
        self.assertTrue(release_blocked(ReleaseGate().apply(report)))
        self.assertEqual(ReleaseGate(min_pass_percent=75).failures(report), [])
        self.assertTrue(ReleaseGate(min_pass_percent=76).failures(report))
        report["results"][0].update(severity="warning", status="failed")
        self.assertTrue(ReleaseGate(max_failed_warnings=0).failures(report))

    def test_invalid_rules_fail_closed(self):
        for config in ({"min_pass_percent": 101}, {"require_baseline": "true"},
                       {"max_failed_warnings": -1}, {"min_pass": 99}, {"min_pass_percent": True}):
            with self.subTest(config=config), self.assertRaises(ValueError):
                ReleaseGate.model_validate(config)

    def test_cli_blocks_and_writes_report(self):
        with tempfile.TemporaryDirectory() as path:
            gate = Path(path) / "gate.json"
            out = Path(path) / "report.json"
            gate.write_text('{"require_baseline":true}')
            argv = ["guardlens", str(EXAMPLES / "support.json"), "--replay", str(EXAMPLES / "baseline.json"),
                    "--gate", str(gate), "--out", str(out)]
            with patch.object(sys, "argv", argv), redirect_stdout(StringIO()):
                self.assertEqual(main(), 1)
            self.assertEqual(json.loads(out.read_text())["gate_failures"], ["Baseline required"])
            with patch.object(sys, "argv", argv + ["--baseline", str(out)]), redirect_stdout(StringIO()):
                self.assertEqual(main(), 0)
