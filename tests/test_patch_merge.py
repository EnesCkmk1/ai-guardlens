"""Exercise the merge decision without credentials or network access."""
import os
import runpy
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

policy = runpy.run_path(str(Path(__file__).resolve().parents[1] / ".github/patch_merge.py"))
main = policy["main"]
REPO = "example/project"
BOT = "dependabot[bot]"


class MergePolicyTests(unittest.TestCase):
    def setUp(self):
        self.pr = dict(state="open", draft=False, commits=1, user=dict(login=BOT),
                       head=dict(sha="tested", ref="dependabot/pip/example", repo=dict(full_name=REPO)),
                       base=dict(ref="main", sha="base"))
        self.run = dict(id=12, run_attempt=1, path=".github/workflows/checks.yml",
                        head_sha="tested", pull_requests=[dict(number=9, head=dict(sha="tested"),
                                                           base=dict(sha="base"))])
        self.commit = dict(author=dict(login=BOT), commit=dict(
            verification=dict(verified=True),
            message="Bump dependencies\n---\nupdated-dependencies:\n"
                    "- dependency-name: first\n  update-type: version-update:semver-patch\n"
                    "- dependency-name: second\n  update-type: version-update:semver-patch\n...\n"))
        self.view = dict(headRefOid="tested", mergeStateStatus="CLEAN", reviewDecision="",
                         statusCheckRollup=[dict(conclusion="SUCCESS"), dict(conclusion="SKIPPED")])
        self.jobs = [dict(name=name, conclusion="success") for name in ("contracts", "sdk")]
        self.merge = Mock(return_value={"message": "Simulated merge"})

    def call(self, cmd, path, *args):
        if cmd == "pr":
            return self.view
        if path.endswith("/merge"):
            return self.merge(*args)
        if path.endswith("/jobs"):
            return {"jobs": self.jobs}
        if "/commits/" in path:
            return self.commit
        if path.endswith("/pulls/9"):
            return self.pr
        self.fail(path)

    def evaluate(self):
        with patch.dict(os.environ, GITHUB_REPOSITORY=REPO), patch.dict(
            main.__globals__, gh=self.call, time=Mock()
        ):
            main({"workflow_run": self.run})

    def test_patch_merges_only_the_tested_commit(self):
        self.evaluate()
        self.merge.assert_called_once()
        self.assertIn("sha=tested", self.merge.call_args.args)

    def test_manual_review(self):
        for obj, key, value in [
            (self.pr, "commits", 2), (self.pr, "draft", True),
            (self.pr["user"], "login", "contributor"),
            (self.pr["head"]["repo"], "full_name", "fork/project"),
            (self.pr["head"], "sha", "new"), (self.pr["base"], "sha", "new"),
            (self.commit["commit"]["verification"], "verified", False),
            (self.view, "reviewDecision", "CHANGES_REQUESTED"),
            (self.view, "statusCheckRollup", [dict(conclusion="FAILURE")]),
            (self.view, "statusCheckRollup", [dict(status="IN_PROGRESS")]),
            (self.jobs[1], "conclusion", "skipped"),
        ]:
            with self.subTest(key=key, value=value), patch.dict(obj, {key: value}):
                self.evaluate()
                self.merge.assert_not_called()

    def test_mixed_or_unknown_updates(self):
        data = self.commit["commit"]
        for kind in ("minor", "major", "unknown"):
            with patch.dict(data, message=data["message"].replace("semver-patch", "semver-" + kind, 1)):
                self.evaluate()
                self.merge.assert_not_called()
