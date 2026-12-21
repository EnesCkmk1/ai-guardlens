"""Check the hosted artifact separately from the local application."""
import tempfile
import unittest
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
        if tag in {"img", "link", "script"}:
            self.files.append(element.get("src") or element["href"])


class DemoTests(unittest.TestCase):
    def test_self_contained_demo(self):
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory)
            with patch.object(build_demo, "OUT", output):
                build_demo.build()
            assets = Assets()
            assets.feed((output / "index.html").read_text())
            self.assertEqual(len(set(assets.ids)), len(assets.ids))
            for element in ("scenario", "resetDemo", "search", "downloads", "comparison"):
                self.assertIn(element, assets.ids)
            for element in ("new", "modal", "editor", "mode"):
                self.assertNotIn(element, assets.ids)
            self.assertNotIn("/builder.js", assets.files)
            self.assertEqual({f.name for f in output.iterdir()},
                             {"index.html", *(url.lstrip("/") for url in assets.files)})
