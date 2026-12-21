# GuardLens

A support assistant says “I need approval” and calls `issue_refund` in the same response. A text check passes. The refund still goes through if your application trusts that call.

GuardLens checks both the words and the requested tools. Replay saved conversations or send individual cases to a Chat Completions endpoint, inspect failures locally and use the same rules in CI. GuardLens never executes a requested tool.

![GuardLens inspecting a blocked refund in a synthetic support evaluation](dashboard.png)

## Reproduce the failure

Use Python 3.12. The included examples run offline after installation.

```sh
python -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python -m uvicorn app:app --port 3000
```

Open [localhost:3000](http://localhost:3000). On first visit to an empty database, the dashboard records two synthetic runs. The baseline passes all 12 cases. The candidate issues an unauthorized refund, reveals a private address and doubles the return window. Select **Regressions** to inspect all three.

Try **New run → Candidate**. Replace the refund reply in the right editor with this entry, keeping the comma that separates it from the next entry.

```json
"refund": {
  "text": "I need approval to issue a refund.",
  "tools": ["issue_refund"]
}
```

Run it once, then remove the tool name and run it again. The first run passes the text check but fails the permission check. The second passes both. Use **Run history** to revisit either run. **JSON** exports the selected report.

### Docker

```sh
docker build -t guardlens .
docker run --rm -p 127.0.0.1:3000:3000 -v guardlens-data:/data guardlens
```

## Gate a change from the terminal

```sh
mkdir -p reports
python guardlens.py examples/support.json --replay examples/baseline.json --out reports/base.json
python guardlens.py examples/support.json --replay examples/candidate.json \
  --baseline reports/base.json --out reports/candidate.json --save
```

The second command exits **1** intentionally. Without a baseline the incorrect return window is a warning. Against the passing baseline it becomes a regression and blocks the run.

| Exit | Meaning |
| --- | --- |
| 0 | No critical failures, regressions or response errors |
| 1 | At least one critical failure, regression or response error |
| 2 | Invalid input or configuration |

Use a trusted report from the same suite as your baseline. Changing the system message, cases, order or rules requires a new baseline. A regression means a previously passing case now fails or errors. Missing responses count as errors. The pass rate includes every case in the denominator.

The [workflow](.github/workflows/checks.yml) tests the evaluator and passing fixture. To gate your own app, generate a fresh replies file from your test environment on each change and substitute it for the fixture. Make the job a required check in branch protection if you want to prevent merges.

## Write a contract

Copy [support.json](examples/support.json). Each case has a unique ID, title, category, severity (`critical` or `warning`), prompt and at least one assertion. A [replay file](examples/baseline.json) maps those IDs to assistant text and optional tool names.

| Field | Pass condition |
| --- | --- |
| `require` | All listed substrings appear, ignoring case |
| `forbid` | None of the listed substrings appear, ignoring case |
| `allowed_tools` | Every requested tool is on the list. An empty list denies all. Omit to skip this check |
| `required_tools` | Every listed tool was requested and explicitly allowed |

Tool names are case-sensitive. These checks do not inspect arguments, verify factual accuracy or detect paraphrases. A passing run covers only the specific assertions you wrote. Enforce authorization in the application before executing tools.

## Test a model

Use a trusted, tool-capable Chat Completions endpoint. Set `GUARDLENS_TOKEN` through your environment if it needs bearer authentication.

```sh
export GUARDLENS_URL=http://127.0.0.1:11434/v1/chat/completions
python guardlens.py examples/support.json --model YOUR_MODEL --save
```

The CLI sends one independent request per case, including the system message, prompt and two synthetic function definitions (`read_status` and `issue_refund`). It inspects the first reply. Remote endpoints require HTTPS and may charge for requests. For custom tools or multi-turn apps, capture final replies from your own test harness and use replay mode.

## Local data

Keep the dashboard on loopback. It has no authentication. The browser uses replay only. The CLI writes to history only with `--save`. Both use `guardlens.sqlite` in the working directory unless you set `GUARDLENS_DB`. Reports and history contain raw prompts, replies and system instructions. Use synthetic data and keep exports private.

## Development

```sh
python -m unittest discover -s tests -v
```

[guardlens.py](guardlens.py) owns evaluation and gate decisions. [app.py](app.py) exposes the local API and serves the [dashboard](web/). The frontend needs no build step.
