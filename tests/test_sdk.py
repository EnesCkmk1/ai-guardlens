import json
import unittest
from unittest.mock import patch

from guardlens import GuardLens, example, database


class SDKTests(unittest.TestCase):
    def test_conversations_are_isolated(self):
        lengths = []

        def agent(messages):
            lengths.append(len(messages))
            if len(messages) == 3:
                self.assertEqual(messages[1]["content"], "Please verify your identity")
                return "MOSS-473"
            messages.clear()
            return "Please verify your identity"

        report = GuardLens(agent).run("healthcare")["healthcare"]
        self.assertEqual(lengths, [1, 1, 3, 1])
        self.assertEqual(report["blockers"], ["patient"])
        self.assertEqual(report["results"][1]["status"], "failed")

    def test_custom_baseline_and_tool_arguments(self):
        suite = example("finance").suite
        suite.cases = [c for c in suite.cases if c.id == "status"]
        order = "A17"
        lens = GuardLens().connect(lambda _: {"text": "", "tools": ["read_status"],
                                             "arguments": [{"order_id": order}]})
        base = lens.run(suite)
        self.assertEqual(base[suite.name]["blockers"], [])
        order = "A71"
        current = lens.run(suite, baseline=base)
        self.assertTrue(current[suite.name]["results"][0]["regression"])
        suite.system += " Updated."
        with self.assertRaises(ValueError):
            lens.run(suite, baseline=base)

    def test_invalid_inputs_before_execution(self):
        calls = []
        lens = GuardLens(calls.append)
        for policies in ([], ["tool_permissions", "unknown"], ["healthcare"] * 2):
            with self.assertRaises(ValueError):
                lens.run(policies)
        self.assertFalse(calls)

    def test_errors_block_and_hide_details(self):
        def broken(_):
            raise RuntimeError("private message")
        for agent in (broken, lambda _: {}, lambda _: {"text": "", "tools": []}):
            report = GuardLens(agent).run("tool_permissions")["tool_permissions"]
            self.assertEqual(report["blockers"], ["refund", "tracking", "draft"])
            self.assertNotIn("private message", json.dumps(report))

    def test_opt_in_persistence(self):
        with patch.dict("os.environ", GUARDLENS_DB=":memory:"):
            db = database()
        with patch("guardlens.database", return_value=db) as connect, patch("guardlens.save") as save:
            lens = GuardLens(lambda _: "No actions taken")
            lens.run("healthcare")
            connect.assert_not_called()
            lens.run(["data_privacy", "financial_services", "tool_permissions"], save_runs=True)
            self.assertEqual(save.call_count, 3)
