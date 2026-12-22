"""Render the static guide fragments as Markdown without the site navigation."""
from html.parser import HTMLParser
from urllib.parse import urljoin

ORIGIN = "https://guardlens.ecak.dk"


class GuideMarkdown(HTMLParser):
    def __init__(self, path):
        super().__init__()
        self.source = ORIGIN + path
        self.parts = []
        self.pre = False
        self.skip = False

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "button":
            self.skip = True
        elif tag == "pre":
            self.pre = True
            lang = attrs.get("data-language", "text").lower()
            self.parts.append("```" + lang + "\n")
        elif tag == "a":
            if self.parts and self.parts[-1].startswith("]("):
                self.parts.append("\n\n")
            self.target = urljoin(self.source, attrs["href"])
            self.parts.append("[")
        elif tag == "code" and not self.pre:
            self.parts.append("`")
        elif tag == "span":
            self.parts.append(" — ")
        elif tag in ("b", "strong"):
            self.parts.append("**")
        elif tag in ("h1", "h2", "li"):
            self.parts.append({"h1": "# ", "h2": "## ", "li": "- "}[tag])

    def handle_endtag(self, tag):
        if tag == "button":
            self.skip = False
        elif tag == "pre":
            self.pre = False
            self.parts.append("\n```\n\n")
        elif tag == "a":
            self.parts.append(f"]({self.target})")
        elif tag == "code" and not self.pre:
            self.parts.append("`")
        elif tag in ("strong", "b"):
            self.parts.append("**")
        elif tag == "h1":
            self.parts.append(f"\n\nSource: {self.source}\n\n")
        elif tag in ("h2", "p", "summary", "ul", "div"):
            self.parts.append("\n\n")
        elif tag == "li":
            self.parts.append("\n")

    def handle_data(self, data):
        if not self.skip and (data.strip() or self.pre or data == " "):
            self.parts.append(data)

    def render(self, html):
        self.feed(html)
        self.close()
        return "".join(self.parts).strip() + "\n"
