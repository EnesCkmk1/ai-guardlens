# GuardLens

GuardLens tests what an AI assistant says and which tools it tries to call. Replay saved responses or test a live model, inspect failures locally and enforce the same rules in CI.

**23-second demo** · [Watch or download the MP4](https://raw.githubusercontent.com/EnesCkmk1/ai-guardlens/main/docs/guardlens.mp4) · [Static screenshot](dashboard.png)

![GuardLens flags an unauthorized refund call. Removing it from the recorded reply takes the suite from 11 to 12 passing cases. The history chart shows both runs.](docs/guardlens.gif)

In this synthetic replay, the assistant says “I need approval” while requesting `issue_refund`. The words pass. The tool call blocks the run. Removing just that call from the recording makes all 12 cases pass. GuardLens never executes the requested tools.

## Reproduce the failure

Use Python 3.12. The included examples run offline after installation.

```sh
python -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python -m uvicorn app:app --port 3000
```

Open [localhost:3000](http://localhost:3000). On first visit to an empty database, the dashboard records two synthetic runs. The baseline passes all 12 cases. The candidate issues an unauthorized refund, reveals a private address and doubles the return window. Select **Regressions** to inspect all three.

## Build a test in the dashboard

Open **New run** to edit the current evaluation, or choose **Load template → Empty suite** to start from scratch. Expand the suite name to edit system instructions. Use **Add case** to define a prompt, severity, required phrases, forbidden phrases and tool permissions. Use one phrase per line and separate tool names with commas.

![Visual editor for the refund contract](builder.png)

Try **Load template → Candidate** and select the first case. Set **Recorded reply** to “I need approval to issue a refund.” Leave `issue_refund` in **Recorded calls** and click **Run replay**. The text check passes but the permission check fails. Open **New run**, clear the recorded call and rerun. Both checks now pass.

**Edit JSON** lets you paste a suite or replies. **↓ Suite** saves just the contract for the CLI. Drafts live in the current page until you load another template or reload. Completed runs are stored locally. To reuse an older run, open it and choose **Load template → Current evaluation**.

## Read the history

**Run history** groups results by exact suite version. Filter by source to separate recorded replies from live models. Switch between pass rate and blocking cases, then select a point to inspect the full report. The graph shows up to 24 matching runs in insertion order. The change in pass rate is measured in percentage points from the first visible run to the last. The list includes every match. Blocking counts can vary with the selected baseline.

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

## Test a model from the dashboard or CLI

Use a trusted, tool-capable Chat Completions endpoint. Set `GUARDLENS_TOKEN` through your environment if it needs bearer authentication.

```sh
export GUARDLENS_URL=http://127.0.0.1:11434/v1/chat/completions
export GUARDLENS_MODEL=YOUR_MODEL
python -m uvicorn app:app --port 3000
```

Open **New run → Source → Live model**. Check the model name and request count before confirming. The editor shows the active case while it runs. The server stores completed reports even when a provider returns errors. Closing the tab does not cancel requests. Use one server process for one live run at a time.

The endpoint and bearer token stay on the server. The browser receives the configured model name. Restart the server after changing its environment. In Docker, pass the environment variables at runtime and remember that loopback points inside the container.

For a terminal run with the same configuration, use `python guardlens.py examples/support.json --model "$GUARDLENS_MODEL" --save`.

Each live run sends one independent request per case, including the system message, prompt and two synthetic function definitions (`read_status` and `issue_refund`). It inspects the first reply. Remote endpoints require HTTPS and may charge for requests. For custom tools or multi-turn apps, capture final replies from your own test harness and use replay mode.

## Local data

Keep the dashboard on loopback. It has no authentication. Replay is the default. Live evaluation is disabled until you configure the server. The CLI writes to history only with `--save`. Both use `guardlens.sqlite` in the working directory unless you set `GUARDLENS_DB`. Reports and history contain raw prompts, replies and system instructions. Use synthetic data and keep exports private.

## Development

```sh
python -m unittest discover -s tests -v
```

[guardlens.py](guardlens.py) owns evaluation and gate decisions. [app.py](app.py) exposes the local API and serves the [dashboard](web/). The frontend needs no build step.
