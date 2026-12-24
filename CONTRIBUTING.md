# Contributing to GuardLens

For bugs, include the GuardLens version, a minimal synthetic example, and the expected and actual verdicts. For security concerns, follow [SECURITY.md](SECURITY.md).

## Run the checks

Use Python 3.12 in a virtual environment and Node.js 22 or newer. From the repository root, run the checks relevant to your change.

```sh
python -m pip install -r requirements.txt ".[langchain,agents]"
python -m unittest discover -s tests
python build_demo.py
```

For the TypeScript SDK, keep the same Python environment active.

```sh
cd sdk
npm ci
npm test
python test/parity.py
```

## Open a pull request

- Make one focused change. Explain the behavior it affects and list the checks you ran.
- Include a regression test for bug fixes. For policy changes, show both a passing and a failing reply.
- Use fictional data and simulated tools. Never commit model credentials, customer conversations or private reports.
- Edit the sources in `site/` or `web/` for website changes. The build generates `dist/`.
- Update the guides and the Unreleased section of [CHANGELOG.md](CHANGELOG.md) for user-facing changes.

## Dependency updates

Dependabot checks dependencies weekly. A signed Dependabot patch can merge automatically after the Python and SDK jobs pass and GitHub reports a clean merge with no outstanding checks. Adding a commit or changing the tested revision requires another review. Minor, major and mixed updates stay open for manual review.
