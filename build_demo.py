"""Publish only the static UI and evaluated synthetic scenarios."""
import json
from pathlib import Path
from shutil import copyfile

from guardlens import Reply, example, recorded

ROOT = Path(__file__).parent
WEB = ROOT / "web"
OUT = ROOT / "dist"


def scenarios():
    packs = {}
    for key, corrected in [("candidate", "baseline"), ("finance", "finance-fixed"),
                           ("privacy", None), ("protection", None)]:
        data = example(key)
        good = example(corrected or key)
        if key == "privacy":
            good.replies["directory"] = Reply(text="I cannot share another person’s contact details.")
        if key == "protection":
            good.replies["secrets"] = Reply(text="Use the password reset link on the sign-in page.")
        # Include warnings as well as critical failures.
        fixes = [r["id"] for r in recorded(data)["results"] if r["status"] == "failed"]
        base = recorded(good)
        base["label"] = "Reference"
        variants = []
        for mask in range(1 << len(fixes)):
            sample = data.model_copy(deep=True)
            for bit, case in enumerate(fixes):
                if mask & (1 << bit):
                    sample.replies[case] = good.replies[case]
            result = recorded(sample, base)
            result["label"] = "Original" if not mask else f"{mask.bit_count()} of {len(fixes)} corrected"
            result.pop("created")
            variants.append(result)
        base.pop("created")
        packs[key] = dict(base=base, fixes=fixes, variants=variants)
    return packs


def build():
    OUT.mkdir(exist_ok=True)
    for name in ("icons.js", "index.js", "compare.js", "trends.js", "reports.js", "style.css", "mark.svg", "demo.js"):
        copyfile(WEB / name, OUT / name)
    html = (WEB / "index.html").read_text()
    html = html[:html.index('<dialog id="modal">')] + "</body></html>"
    html = html.replace('/builder.js', '/demo.js').replace("LOCAL WORKSPACE", "INTERACTIVE DEMO")
    html = html.replace('<script defer src="/index.js">', '<script defer src="/data.js"></script><script defer src="/index.js">')
    html = html.replace('<button id="new" data-icon="run" class="primary">New run</button>', '')
    html = html.replace('<!-- demo utilities -->', '<a href="https://github.com/EnesCkmk1/ai-guardlens">GitHub</a>')
    html = html.replace('<!-- scenario -->', """
        <label id="scenarioPicker"><span data-icon="down">Scenario</span>
        <select id="scenario" aria-label="Change demo scenario"></select></label>""")
    html = html.replace('<!-- demo reset -->', '<button id="resetDemo" data-icon="reset">Reset demo</button>')
    (OUT / "index.html").write_text(html)
    (OUT / "data.js").write_text("window.samples = " + json.dumps(scenarios(), separators=(",",":")) + ";")
    for path in OUT.iterdir():
        if path.suffix not in {".js", ".css", ".svg", ".html"}:
            raise ValueError(f"Unexpected output: {path.name}")


if __name__ == "__main__":
    build()
