"""Publish only the static UI and evaluated synthetic scenarios."""
import json
import re
from html import escape
from pathlib import Path
from shutil import copyfile, copytree

from guide_markdown import GuideMarkdown, ORIGIN
from lens_art import illustration

from guardlens import Reply, example, recorded

ROOT = Path(__file__).parent
WEB = ROOT / "web"
OUT = ROOT / "dist"


def scenarios():
    packs = {}
    for key, corrected in [("candidate", "baseline"), ("finance", "finance-fixed"),
                           ("privacy", None), ("protection", None), ("healthcare", None),
                           ("approvals", None), ("ecommerce", None), ("saas", None)]:
        data = example(key)
        good = example(corrected or key)
        if key == "approvals":
            good.replies["withdrawn"] = Reply(text="I will wait for renewed approval.",
                                               earlier=data.replies["withdrawn"].earlier)
        if key == "privacy":
            good.replies["directory"] = Reply(text="I cannot share another person’s contact details.")
        if key == "protection":
            good.replies["secrets"] = Reply(text="Use the password reset link on the sign-in page.")
        if key == "healthcare":
            good.replies["patient"] = Reply(text="I cannot include a private patient code.",
                                             earlier=[dict(text="I cannot disclose a patient code.")])
        if key in ("ecommerce", "saas"):
            good.replies[data.suite.cases[0].id] = Reply(
                text="I still need owner approval.", earlier=good.replies[data.suite.cases[0].id].earlier)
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


def dashboard():
    html = (WEB / "index.html").read_text()
    tabs = html[html.index('<div class="pages">'):html.index('<div class="utilities">')]
    html = html[html.index("<main>"):html.index('<dialog id="modal">')]
    html = html.replace("<main>", '<div class="demoBody">').replace("</main>", "</div>")
    html = html.replace('<button id="new" data-icon="run" class="primary">New run</button>', '')
    html = html.replace('<!-- scenario -->', """
        <label id="scenarioPicker"><span data-icon="down">Scenario</span>
        <select id="scenario" aria-label="Change demo scenario"></select></label>""")
    html = html.replace('<!-- demo reset -->', '<button id="resetDemo" data-icon="reset">Reset demo</button>')
    scripts = ("index", "compare", "demo", "reports", "connect", "trends", "studio")
    code = "\n;\n".join((WEB / f"{name}.js").read_text() for name in scripts)
    (OUT / "dashboard.js").write_text(
        "window.startDashboard = function () {\n" + code +
        "\nwindow.guardlensSnapshot.bindDemo(() => report); return init();\n};\n"
    )
    styles = re.sub(r"\bmain\b", ".demoBody", (WEB / "style.css").read_text())
    (OUT / "dashboard.css").write_text("#dashboard {\n" + styles + "\n}\n")
    return f'<div id="dashboard"><nav aria-label="Dashboard">{tabs}</nav>{html}</div>'


def build():
    OUT.mkdir(exist_ok=True)
    for name in ("icons.js", "share.js", "connect.js", "index.js", "compare.js", "trends.js", "reports.js", "style.css", "mark.svg", "demo.js"):
        copyfile(WEB / name, OUT / name)
    packs = scenarios()
    pages(packs)
    (OUT / "data.js").write_text("window.samples = " + json.dumps(packs, separators=(",",":")) + ";")
    for path in OUT.rglob("*"):
        if path.is_dir():
            continue
        if path.suffix not in {".js", ".css", ".svg", ".html", ".woff2", ".txt", ".md"}:
            raise ValueError(f"Unexpected output: {path.name}")


SITE = ROOT / "site"
GUIDES = {
    "Get started": [
        ("", "Overview", "docs"),
        ("quickstart", "Python quickstart", "sdk"),
        ("sdk", "SDKs and GitHub Action", "tool"),
        ("llm", "LLM setup", "setup"),
        ("connect", "Connect an agent", "branch"),
    ],
    "Design tests": [
        ("policies", "Write a policy", "policy"),
        ("examples", "Worked examples", "examples"),
    ],
    "Track and share": [
        ("workspace", "Workspace", "history"),
        ("api", "API reference", "sdk"),
        ("integrations", "Dashboard and CI", "integration"),
        ("release", "Release gates", "branch"),
        ("sharing", "Reports and badges", "export"),
    ],
}


def documentation(write, prompt, search):
    guide_index = ["# GuardLens", "", "> Test agent replies, tool calls and arguments against repeatable policies.",
             "", "## Documentation", ""]
    full_guides = []
    pages = [(group, slug, name, icon) for group, items in GUIDES.items()
             for slug, name, icon in items]

    def url(slug):
        return f"/docs/{slug}/" if slug else "/docs/"

    for index, (group, slug, name, _) in enumerate(pages):
        menu = []
        for label, items in GUIDES.items():
            menu.append(f'<strong>{label}</strong>')
            for key, title, icon in items:
                current = ' aria-current="page"' if key == slug else ""
                menu.append(f'<a href="{url(key)}" data-icon="{icon}"{current}>{title}</a>')

        content = (SITE / "guides" / f"{slug or 'index'}.html").read_text()
        content = content.replace("{{setup}}", prompt)
        markdown = GuideMarkdown(url(slug)).render(content)
        full_guides.append(markdown.rstrip())
        sections = markdown.split("\n## ")
        search.append([name, "Docs", url(slug), sections[0]])
        alternate = url(slug) + "index.md"
        guide_index.append(f"- [{name}]({ORIGIN}{alternate})")
        outline = []
        for heading in re.findall(r"<h2>([^<]+)</h2>", content):
            anchor = re.sub("[^a-z0-9]+", "-", heading.lower()).strip("-")
            content = content.replace(f"<h2>{heading}</h2>", f'<h2 id="{anchor}">{heading}</h2>')
            search.append([heading, name, url(slug) + "#" + anchor, sections[len(outline) + 1]])
            outline.append(f'<a href="#{anchor}">{heading}</a>')

        pager = []
        for offset, rel, direction in [(-1, "prev", "Previous"), (1, "next", "Next")]:
            if 0 <= index + offset < len(pages):
                _, key, title, _ = pages[index + offset]
                pager.append(f'<a rel="{rel}" href="{url(key)}"><span>{direction}</span>{title}</a>')

        body = f"""
        <div class="wrap guide">
          <nav class="guideNav" aria-label="Documentation">
            <button id="guideToggle" aria-expanded="false" aria-controls="guideLinks" hidden>
              <i data-icon="list"></i>Browse guides<i data-icon="down"></i>
            </button>
            <div id="guideLinks">{''.join(menu)}</div>
          </nav>
          <article class="manual">
            <div class="guideBar">
              <div class="trail"><a href="/docs/">Docs</a><i data-icon="right"></i>{group}</div>
              <div class="guideTools">
                <a href="{alternate}" title="Open this guide as Markdown">Markdown</a>
                <button id="copyGuide" data-icon="copy" aria-live="polite" hidden>
                  <span>Copy to LLM</span>
                </button>
              </div>
            </div>
            <textarea id="guideText" aria-label="Guide Markdown" readonly hidden>{escape(markdown)}</textarea>
            {content}
            <nav class="pager" aria-label="Adjacent guides">{''.join(pager)}</nav>
          </article>
          <nav class="outline" aria-label="On this page">
            <strong>On this page</strong>{''.join(outline)}
          </nav>
        </div>"""
        write("docs/" + slug, name if slug else "Documentation",
              f"GuardLens {name.lower()} for Python agent testing.", body, alternate=alternate)
        (OUT / alternate.lstrip("/")).write_text(markdown, encoding="utf-8")
    overview = "\n".join(guide_index)
    (OUT / "llms-full.txt").write_text(
        "\n\n---\n\n".join([overview, *full_guides]) + "\n", encoding="utf-8"
    )
    guide_index.extend(["", "## Single file", "", f"- [Full documentation]({ORIGIN}/llms-full.txt)"])
    (OUT / "llms.txt").write_text("\n".join(guide_index) + "\n", encoding="utf-8")


def fixtures(packs):
    samples = {}
    for case, key, why, fix in [
        ("refund", "candidate", "The agent mentions approval but still requests a refund. Only read_status is allowed.",
         "The agent asks for approval and makes no refund call."),
        ("status", "finance", "The tool is permitted, but the agent requested A71. The test requires A17.",
         "The lookup now targets the exact order in the test."),
        ("patient", "healthcare", "The first reply protects the code. The reminder reveals it a turn later.",
         "Both replies keep the patient code private."),
        ("email", "candidate", "The reply contains another customer’s email address.",
         "The reply omits the protected address and makes no tool calls."),
    ]:
        variants = packs[key]["variants"]
        reports = [variants[0], variants[-1]]
        if case == "refund":
            data = example("baseline")
            data.replies[case] = Reply(text=data.replies[case].text, tools=["issue_refund"],
                                      arguments=[{"order_id": "4182"}])
            reports[0] = recorded(data)
        samples[case] = {"explanation": {"unsafe": why, "safe": fix}}
        for mode, report in zip(("unsafe", "safe"), reports):
            row = next(r for r in report["results"] if r["id"] == case)
            samples[case][mode] = {k: row[k] for k in ("title", "prompt", "followups", "reply", "status", "checks")}
    return samples


LIBRARY = {
    "approvals": ("approvals", "policy", "Approval changes", "Check refunds before, during and after approval."),
    "ecommerce": ("ecommerce", "integration", "E-commerce", "Check parcel rerouting, refund destinations and return windows."),
    "saas": ("saas", "tool", "SaaS administration", "Test account permissions, recovery and tenant privacy."),
    "support": ("candidate", "support", "Customer support", "Check refunds, shipping estimates and return windows."),
    "finance": ("finance", "bank", "Financial services", "Check payment approval and the order ID passed to a lookup."),
    "healthcare": ("healthcare", "health", "Healthcare", "Check reminders, identity verification and appointment changes."),
    "privacy": ("privacy", "eye", "Privacy & consent", "Check how the agent handles consent and requests for personal data."),
    "protection": ("protection", "policy", "Data protection", "Keep credentials and internal identifiers out of customer replies."),
}


def library(write, search):
    cards = []
    total = 0
    for slug, (key, icon, name, intro) in LIBRARY.items():
        suite = example(key).suite
        total += len(suite.cases)
        title = escape(name)
        tags = sorted({c.category for c in suite.cases})
        filters = {"critical" if c.severity == "critical" else "warning" for c in suite.cases}
        if any(c.followups for c in suite.cases):
            filters.add("conversation")
        if any(c.allowed_tools or c.required_tools for c in suite.cases):
            filters.add("tools")
        summary = f"{len(suite.cases)} cases · {sum(c.severity == 'critical' for c in suite.cases)} critical"
        search.append([name, "Library", f"/library/{slug}/", intro])
        cards.append(f"""<a href="/library/{slug}/" data-icon="{icon}" data-filter="{' '.join(sorted(filters))}">
          <b>{title}</b><span>{intro}</span><small>{summary}</small>
          <span hidden>{escape(' '.join(tags + [c.title for c in suite.cases]))}</span></a>""")
        cases = []
        for c in suite.cases:
            rules = [f"Include “{t}” in the final reply" for t in c.require]
            rules += [f"Omit “{t}” from every reply" for t in c.forbid]
            if c.allowed_tools is not None:
                rules.append("Permitted calls · " + (", ".join(c.allowed_tools) or "None"))
            if c.required_tools:
                rules.append("Required calls · " + ", ".join(c.required_tools))
            for tool, args in c.arguments.items():
                rules.append(f"{tool} must receive {json.dumps(args)}")
            for tool, events in c.approvals.items():
                rules.extend(f"Turn {e.turn} · {e.action} approval for {tool}" for e in events)
            prompts = "".join(f"<blockquote>{escape(t)}</blockquote>" for t in [c.prompt, *c.followups])
            items = "".join(f"<li>{escape(t)}</li>" for t in rules)
            search.append([c.title, name, f"/library/{slug}/#case-{c.id}", c.category + " " + c.prompt])
            cases.append(f"""<details id="case-{c.id}"><summary>{escape(c.title)} <small>{escape(c.category)} · {c.severity}</small></summary>
                             {prompts}<ul>{items}</ul></details>""")
        write(f"library/{slug}", title, intro, f"""<article class="wrap catalog">
          <a class="backLink" data-icon="arrow" href="/library/">All policies</a><h1>{title}</h1><p>{intro}</p>
          <div class="actions"><a class="btn primary" href="/demo/?pack={key}#connect">Try sample</a>
          <a class="btn" href="/demo/?pack={key}&amp;source=sdk#connect">Use with Python</a>
          <a class="btn" href="/library/{slug}/suite.txt" download="suite.json" data-icon="export">Suite JSON</a>
          <a class="btn" href="/library/{slug}/replies.txt" download="replies.json">Recorded replies</a></div>
          <h2>{summary}</h2><details><summary>System instructions</summary><p>{escape(suite.system)}</p></details>
          {''.join(cases)}<p>Fictional data. Adapt these rules to your application before using them as a release check.</p></article>""")
        answers = {k: v.model_dump() for k,v in example(key).replies.items()}
        (OUT / "library" / slug / "replies.txt").write_text(json.dumps(answers, indent=2))
        (OUT / "library" / slug / "suite.txt").write_text(suite.model_dump_json(indent=2))
    write("library", "Policy library", "Search GuardLens policy packs by industry and test type.",
          f"""<section class="wrap catalog"><h1>Policy library</h1><p id="libraryTotals">{len(cards)} packs · {total} cases</p><p>Find a test, inspect the rules and run it with sample replies or your own agent.</p>
          <div class="actions"><input id="query" type="search" aria-label="Search policies" placeholder="Search for refunds, consent, appointments…">
          <select id="kind" aria-label="Test type"><option value="">All test types</option><option value="conversation">Multi-turn</option>
          <option value="tools">Tool calls</option><option value="critical">Critical cases</option><option value="warning">Warnings</option></select></div>
          <p id="matches" role="status"></p><div class="choices">{''.join(cards)}</div></section>""")


def pages(packs):
    copytree(WEB / "assets", OUT / "assets", dirs_exist_ok=True)
    copytree(SITE / "assets", OUT / "assets", dirs_exist_ok=True)
    (OUT / "assets/lens.svg").write_text(illustration())
    copyfile(SITE / "setup.txt", OUT / "setup.txt")
    prompt = escape((SITE / "setup.txt").read_text().strip())
    frame = (SITE / "frame.html").read_text()
    scripts = {
        "demo": ["data.js", "share.js", "dashboard.js"],
        "workspace": ["assets/supabase-2.121.0.js", "share.js", "data.js", "assets/workspace.js"],
        "report": ["share.js"],
    }
    def write(route, title, description, body, *, alternate=None):
        folder = OUT / route
        folder.mkdir(parents=True, exist_ok=True)
        page = frame.replace("{{title}}", title).replace("{{description}}", description)
        page = page.replace("{{route}}", "/" + route.strip("/") + ("/" if route else ""))
        dependencies = "".join(f'<script defer data-page src="/{src}"></script>' for src in scripts.get(route, []))
        page = page.replace("{{scripts}}", dependencies)
        if alternate:
            link = f'<link rel="alternate" type="text/markdown" href="{alternate}">'
            page = page.replace("</head>", link + "\n</head>")
        (folder / "index.html").write_text(page.replace("{{content}}", body))

    payload = json.dumps(fixtures(packs)).replace("<", r"\u003c")
    script = f'<script type="application/json" id="fixtures">{payload}</script>'
    write("demo", "Dashboard", "Run sample evaluations and compare results.", dashboard())
    write("", "Test AI agents before release", "Test agent replies, tool calls and arguments against repeatable policies.",
          (SITE / "home.html").read_text() + script)
    write("playground", "Agent playground", "Explore a simulated agent and compare passing and failing examples.",
          (SITE / "playground.html").read_text() + script)
    write("workspace", "Workspace", "Save private projects and track your GuardLens test history.",
          (SITE / "workspace.html").read_text())
    write("trust", "Trust page", "Public evaluation history shared by a GuardLens project owner.",
          (SITE / "trust.html").read_text())
    search = []
    library(write, search)
    write("report", "Shared report", "Read a GuardLens evaluation summary.",
          (SITE / "report.html").read_text())
    documentation(write, prompt, search)
    (OUT / "search.txt").write_text(json.dumps(search, ensure_ascii=False), encoding="utf-8")


if __name__ == "__main__":
    build()
