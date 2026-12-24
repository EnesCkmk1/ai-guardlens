"""Merge a single signed Dependabot commit after the tested revision passes CI."""
import json
import os
import subprocess
import time

BOT = "dependabot[bot]"


def verified_patch(commit):
    if (commit.get("author") or {}).get("login") != BOT:
        return False
    data = commit["commit"]
    if not data["verification"]["verified"]:
        return False
    # Dependabot signs a metadata block after the release notes. Check every
    # dependency in a group and reject missing or ambiguous version metadata.
    _, marker, tail = data["message"].rpartition("\n---\nupdated-dependencies:\n")
    block, end, _ = tail.partition("\n...\n")
    entries = ("\n" + block).split("\n- dependency-name: ")
    if not marker or not end or entries[0] or len(entries) < 2:
        return False
    for entry in entries[1:]:
        kinds = [line.strip() for line in entry.splitlines() if line.strip().startswith("update-type:")]
        if kinds != ["update-type: version-update:semver-patch"]:
            return False
    return True


def eligible(pr, repo, sha, base):
    return (
        pr["state"] == "open" and not pr["draft"] and pr["commits"] == 1
        and pr["user"]["login"] == BOT and pr["base"]["ref"] == "main"
        and pr["base"]["sha"] == base and pr["head"]["sha"] == sha
        and pr["head"]["repo"]["full_name"] == repo
        and pr["head"]["ref"].startswith("dependabot/")
    )


def gh(*args):
    return json.loads(subprocess.check_output(["gh", *args]))


def main(event):
    run = event["workflow_run"]
    repo = os.environ["GITHUB_REPOSITORY"]
    if run["path"] != ".github/workflows/checks.yml" or len(run["pull_requests"]) != 1:
        return
    ref = run["pull_requests"][0]
    sha, base, number = run["head_sha"], ref["base"]["sha"], ref["number"]
    if ref["head"]["sha"] != sha:
        return

    def api(path, *args):
        return gh("api", f"repos/{repo}/{path}", *args)

    path = f"pulls/{number}"
    if not eligible(api(path), repo, sha, base) or not verified_patch(api(f"commits/{sha}")):
        print("Manual review required for this update.")
        return
    jobs = api(f"actions/runs/{run['id']}/attempts/{run['run_attempt']}/jobs")["jobs"]
    if not {"contracts", "sdk"} <= {j["name"] for j in jobs if j["conclusion"] == "success"}:
        return

    # The push workflow may still be running when the PR workflow finishes.
    for _ in range(12):
        view = gh("pr", "view", str(number), "--repo", repo, "--json",
                  "headRefOid,mergeStateStatus,reviewDecision,statusCheckRollup")
        if view["headRefOid"] != sha or view["reviewDecision"] in ("CHANGES_REQUESTED", "REVIEW_REQUIRED"):
            return
        checks = view["statusCheckRollup"]
        if checks and view["mergeStateStatus"] == "CLEAN" and all(
            (c.get("conclusion") or c.get("state")) in ("SUCCESS", "SKIPPED") for c in checks
        ):
            if eligible(api(path), repo, sha, base):
                result = api(path + "/merge", "--method", "PUT", "-f", f"sha={sha}", "-f", "merge_method=merge")
                print(result["message"])
            return
        time.sleep(10)
    print("Checks incomplete or merge blocked. Leaving the PR open.")


if __name__ == "__main__":
    with open(os.environ["GITHUB_EVENT_PATH"]) as stream:
        main(json.load(stream))
