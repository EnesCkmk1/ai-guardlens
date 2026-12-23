# Publishing GuardLens

1. Match the versions in `pyproject.toml`, `sdk/package.json` and `sdk/package-lock.json`. Check the release links, install commands and the workflow generator pin.
2. Run `python -m pip install -r requirements.txt '.[langchain,agents]'`, `python -m unittest discover -s tests` and `python build_demo.py`. In `sdk/` run `npm ci`, `npm test` and `python test/parity.py`.
3. After checks pass on main, create a GitHub release using a lightweight version tag on that commit. Run **Publish GuardLens** on main once for each configured registry. Confirm the commit before dispatch. Registry versions are immutable.
4. Use **Attach tested packages** with the version tag and the numeric publish workflow run ID from the same commit. Check the release checksums and verify clean installs from the registries.

## Registry access

PyPI uses GitHub OIDC for `EnesCkmk1/ai-guardlens`, workflow `publish.yml`, with no environment. For npm, the package owner can open [package settings](https://www.npmjs.com/package/ai-guardlens) and add a trusted GitHub Actions publisher with owner `EnesCkmk1`, repository `ai-guardlens`, workflow `publish.yml`, no environment and permission to publish. The workflow runs on manual dispatch and uses short-lived credentials. Configure it immediately before the next release because unused configurations expire. Keep account tokens out of the repository.

Before the next npm release, sign in as the package maintainer and use a current npm CLI with 2FA. Run the first command once to authorize the workflow and the second to verify it.

```sh
npm trust github ai-guardlens --file publish.yml --repo EnesCkmk1/ai-guardlens --allow-publish
npm trust list ai-guardlens
```

Review repository write access before enabling this trust. The workflow can publish publicly from main. Do not republish an existing version.
