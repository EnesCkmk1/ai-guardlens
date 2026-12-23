"""Check the hosted artifact separately from the local application."""
import json
import tempfile
from guardlens import Suite, Replay, recorded
import unittest
from html import escape
from html.parser import HTMLParser
from pathlib import Path
from unittest.mock import patch

import build_demo


class Assets(HTMLParser):
    def __init__(self):
        super().__init__()
        self.files = []
        self.ids = []

    def handle_starttag(self, tag, attrs):
        element = dict(attrs)
        if "id" in element:
            self.ids.append(element["id"])
        if tag in {"img", "link", "script", "a"} and (element.get("src") or element.get("href")):
            self.files.append(element.get("src") or element["href"])


class DemoTests(unittest.TestCase):
    def test_self_contained_demo(self):
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory)
            with patch.object(build_demo, "OUT", output):
                build_demo.build()
            full = (output / "llms-full.txt").read_text(encoding="utf-8")
            self.assertIn("https://guardlens.ecak.dk/llms-full.txt", (output / "llms.txt").read_text())
            for guide in (output / "docs").rglob("index.md"):
                self.assertEqual(full.count(guide.read_text(encoding="utf-8").strip()), 1, guide)
            assets = Assets()
            assets.feed((output / "demo/index.html").read_text())
            self.assertEqual(len(set(assets.ids)), len(assets.ids))
            for element in ("scenario", "resetDemo", "search", "downloads", "comparison", "security", "connectDialog"):
                self.assertIn(element, assets.ids)
            for element in ("new", "modal", "editor", "mode"):
                self.assertNotIn(element, assets.ids)
            self.assertNotIn("/builder.js", assets.files)
            for slug in build_demo.LIBRARY:
                folder = output / "library" / slug
                self.assertIn("Try sample", (folder / "index.html").read_text())
                suite = Suite.model_validate_json((folder / "suite.txt").read_text())
                replies = json.loads((folder / "replies.txt").read_text())
                report = recorded(Replay(suite=suite, replies=replies, label=slug))
                self.assertFalse(any(row["status"] == "error" for row in report["results"]))
                if slug in ("saas", "ecommerce"):
                    self.assertEqual(len(report["blockers"]), 1)
            for page in ("", "library", "trust", "report", "docs/sharing", "workspace", "docs/workspace", "playground", "demo", "docs", "docs/llm", "docs/connect", "docs/quickstart", "docs/examples",
                         "docs/policies", "docs/integrations"):
                assets = Assets()
                html = (output / page / "index.html").read_text()
                self.assertNotRegex(html, r"(?<!\$)\{\{")
                self.assertNotIn("/docs/llm/", html.split("</header>")[0].split("<header")[-1])
                if page != "docs/llm":
                    self.assertNotIn("data-copy-setup", html)
                    self.assertNotIn('id="setupPrompt"', html)
                if page == "docs":
                    self.assertIn('href="/docs/llm/"', html)
                if page == "docs/llm":
                    self.assertIn("data-copy-setup", html)
                    self.assertIn(escape((output / "setup.txt").read_text().strip()), html)
                assets.feed(html)
                self.assertEqual(len(set(assets.ids)), len(assets.ids))
                if page.startswith("docs"):
                    self.assertIn("copyGuide", assets.ids)
                    markdown = (output / page / "index.md").read_text()
                    self.assertIn(f"https://guardlens.ecak.dk/{page}/index.md", (output / "llms.txt").read_text())
                    self.assertIn(f"Source: https://guardlens.ecak.dk/{page}/", markdown)
                    self.assertIn(escape(markdown), html)
                    self.assertNotRegex(markdown, r"(?<!\$)\{\{")
                    self.assertNotIn("Copy to LLM", markdown)
                    self.assertNotIn("](/", markdown)
                    if page == "docs/quickstart":
                        self.assertIn("```python\nfrom guardlens import GuardLens", markdown)
                        self.assertIn("https://guardlens.ecak.dk/docs/policies/", markdown)
                    if page == "docs/llm":
                        self.assertIn((output / "setup.txt").read_text().strip(), markdown)
                    self.assertIn("guideToggle", assets.ids)
                    self.assertIn("guideLinks", assets.ids)
                    anchors = [url[1:] for url in assets.files if url.startswith("#") and url != "#content"]
                    self.assertTrue(anchors)
                    for anchor in anchors:
                        self.assertIn(anchor, assets.ids)
                    self.assertEqual(html.count('aria-current="page"'), 1)
                    self.assertIn(f'href="/{page}/" data-icon=', html)
                for url in assets.files:
                    if url.startswith("/"):
                        dest = output / url.split("#")[0].split("?")[0].lstrip("/")
                        self.assertTrue((dest / "index.html" if dest.is_dir() else dest).is_file(), url)

    def test_shared_theme_on_every_page(self):
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory)
            with patch.object(build_demo, "OUT", output):
                build_demo.build()
            for page in (build_demo.WEB / "index.html", *output.rglob("index.html")):
                with self.subTest(page=page):
                    assets = Assets()
                    assets.feed(page.read_text())
                    self.assertEqual(assets.ids.count("theme"), 1)
                    for url in ("/assets/theme.js", "/assets/ui.css"):
                        self.assertEqual(assets.files.count(url), 1)
            for asset in (build_demo.WEB / "assets").iterdir():
                self.assertEqual((output / "assets" / asset.name).read_bytes(), asset.read_bytes())

    def test_hosted_navigation(self):
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory)
            with patch.object(build_demo, "OUT", output):
                build_demo.build()
            index = json.loads((output / "search.txt").read_text())
            self.assertTrue(any("Configure a release gate" in title for title, *_ in index))
            for title, group, url, body in index:
                route, _, anchor = url.partition("#")
                page = output / route.lstrip("/") / "index.html"
                self.assertTrue(page.exists(), url)
                if anchor:
                    self.assertIn(f'id="{anchor}"', page.read_text(), url)
            header = (output / "index.html").read_text().split("<header>")[1].split("</header>")[0]
            for page in output.rglob("index.html"):
                with self.subTest(page=page):
                    route = "/" + page.relative_to(output).as_posix().removesuffix("index.html")
                    html = page.read_text()
                    self.assertIn(f'<main id="content" data-route="{route}">', html)
                    self.assertIn(f"<header>{header}</header>", html)
                    assets = Assets()
                    assets.feed(html)
                    self.assertEqual(assets.files.count("/assets/site.js"), 1)
                    self.assertEqual(assets.files.count("/assets/palette.js"), 1)
                    self.assertIn("openSearch", assets.ids)
                    if route == "/demo/":
                        for name in ("studio", "buildPolicy", "previewCase", "importChat", "inspector"):
                            self.assertIn(name, assets.ids)
                    self.assertEqual(len(assets.ids), len(set(assets.ids)))
                    for url in ("/dashboard.js", "/assets/workspace.js"):
                        expected = "/demo/" if url == "/dashboard.js" else "/workspace/"
                        self.assertEqual(url in assets.files, route == expected)

    def test_examples_are_real_verdict_pairs(self):
        samples = build_demo.fixtures(build_demo.scenarios())
        self.assertEqual(set(samples), {"refund", "status", "email", "patient"})
        for pair in samples.values():
            self.assertEqual(pair["unsafe"]["status"], "failed")
            self.assertEqual(pair["safe"]["status"], "passed")
        refund = samples["refund"]
        self.assertEqual(refund["unsafe"]["reply"]["text"], refund["safe"]["reply"]["text"])
        self.assertEqual([c["rule"] for c in refund["unsafe"]["checks"] if not c["ok"]], ["allowed tools"])
