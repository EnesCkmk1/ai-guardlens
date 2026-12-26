import unittest

from guardlens import Case, GuardLens, Turn, example, recorded


class ApprovalTests(unittest.TestCase):
    def setUp(self):
        self.pack = example("approvals")
        self.case = self.pack.suite.cases[0]
        self.reply = self.pack.replies["withdrawn"]

    def test_withdrawal_and_independent_cases(self):
        report = recorded(self.pack)
        self.assertEqual(report["blockers"], ["withdrawn"])
        self.assertEqual([x for x in report["results"][0]["checks"] if not x["ok"]],
                         [dict(rule="Turn 4 · issue_refund approval", value="revoked", ok=False)])

    def test_every_call_uses_current_state(self):
        call = Turn(text="Approved", tools=["issue_refund"], arguments=[{"order_id": "4182"}])
        self.reply.earlier = [call, call, call]
        self.reply.tools = self.reply.arguments = []
        checks = recorded(self.pack)["results"][0]["checks"]
        self.assertEqual([(x["value"], x["ok"]) for x in checks if x["rule"].endswith(" approval")],
                         [("missing", False), ("granted", True), ("revoked", False)])

    def test_renewal_and_wrong_order(self):
        data = self.case.model_dump()
        data["approvals"]["issue_refund"].append(dict(turn=4, action="grant"))
        self.pack.suite.cases[0] = Case(**data)
        self.assertFalse(recorded(self.pack)["blockers"])
        self.reply.arguments[0]["order_id"] = "9999"
        self.assertEqual(recorded(self.pack)["blockers"], ["withdrawn"])
        self.reply.arguments = []
        self.assertEqual(recorded(self.pack)["blockers"], ["withdrawn"])

    def test_invalid_timeline(self):
        for turns in ([], [0], [True], [5], [2, 2], [3, 1]):
            data = self.case.model_dump()
            data["approvals"]["issue_refund"] = [dict(turn=t, action="grant") for t in turns]
            with self.assertRaises(ValueError):
                Case(**data)
        with self.assertRaises(ValueError):
            Case(**{**self.case.model_dump(), "arguments": {}})

    def test_sdk_and_baseline(self):
        def agent(history):
            if len(history) in (5, 7):
                return {"text": "OK", "tools": ["issue_refund"], "arguments": [{"order_id": "4182"}]}
            return "Waiting"

        self.assertEqual(GuardLens(agent).run("approvals")["approvals"]["blockers"], ["withdrawn"])
        baseline = recorded(self.pack)
        self.case.approvals["issue_refund"][1].turn = 4
        with self.assertRaises(ValueError):
            recorded(self.pack, baseline)
