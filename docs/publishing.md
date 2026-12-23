# Publishing GuardLens

1. Match the versions in `pyproject.toml`, `sdk/package.json` and `sdk/package-lock.json`. Check the release links, install commands and the workflow generator pin.
2. Run `python -m pip install -r requirements.txt '.[langchain,agents]'`, `python -m unittest discover -s tests` and `python build_demo.py`. In `sdk/` run `npm ci`, `npm test` and `python test/parity.py`.
3. After checks pass on main, create a GitHub release using a lightweight version tag on that commit. Run **Publish GuardLens** on main once for each configured registry. Confirm the commit before dispatch. Registry versions are immutable.
4. Use **Attach tested packages** with the version tag and the numeric publish workflow run ID from the same commit. Check the release checksums and verify clean installs from the registries.

## Registry access

PyPI uses GitHub OIDC for `EnesCkmk1/ai-guardlens`, workflow `publish.yml`, with no environment. For npm, the package owner must first publish the release tarball using an authenticated npm account with 2FA. Then open package settings and add a trusted GitHub publisher for the same repository and workflow with publish permission. Configure it immediately before the next release because unused configurations expire. Keep account tokens out of the repository.
