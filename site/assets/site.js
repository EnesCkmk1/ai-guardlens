const $ = (id) => document.getElementById(id);
const all = (selector) => [...document.querySelectorAll(selector)];
const current = location.pathname.replace(/\/?$/, "/");
const menu = $("menu");
const header = menu.closest("header");
for (const link of all(".choices a")) {
  link.insertAdjacentHTML("beforeend", icon("open", 18));
}
function toggleMenu(open) {
  menu.innerHTML = icon(open ? "fail" : "menu", 20);
  menu.setAttribute("aria-expanded", String(open));
  $("navigation").classList.toggle("open", open);
}
menu.onclick = () => {
  const open = menu.getAttribute("aria-expanded") !== "true";
  toggleMenu(open);
  if (open) $("navigation").querySelector("a").focus();
};
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && menu.getAttribute("aria-expanded") === "true") {
    toggleMenu(false);
    menu.focus();
  }
});
document.addEventListener("click", (event) => {
  // The icon is replaced on click, so the original target may already be detached.
  if (
    menu.getAttribute("aria-expanded") === "true" &&
    !event.composedPath().includes(header)
  ) {
    toggleMenu(false);
  }
});
header.classList.add("menu-ready");
menu.hidden = false;
for (const button of all("[data-copy-setup]")) {
  const original = [...button.childNodes];
  button.setAttribute("aria-live", "polite");
  let timer;
  button.onclick = async () => {
    const prompt = $("setupPrompt");
    try {
      await navigator.clipboard.writeText(prompt.textContent.trim());
      button.textContent = "Copied! Paste in chat";
      clearTimeout(timer);
      timer = setTimeout(() => button.replaceChildren(...original), 2500);
    } catch {
      $("promptDetails").open = true;
      window.getSelection().selectAllChildren(prompt);
      button.textContent = "Select and copy below";
    }
  };
}
if (location.hash === "#promptDetails" && $("promptDetails"))
  $("promptDetails").open = true;
for (const a of all("header a,.guideNav a")) {
  if (
    a.pathname === current ||
    (["/docs/", "/library/"].includes(a.pathname) &&
      current.startsWith(a.pathname) &&
      a.closest("header"))
  )
    a.setAttribute("aria-current", "page");
}
const copyGuide = $("copyGuide");
if (copyGuide) {
  const text = $("guideText");
  const label = copyGuide.querySelector("span");
  let reset;
  copyGuide.hidden = false;
  copyGuide.onclick = async () => {
    clearTimeout(reset);
    try {
      await navigator.clipboard.writeText(text.value);
      text.hidden = true;
      label.textContent = "Copied";
    } catch {
      text.hidden = false;
      text.focus();
      text.select();
      label.textContent = "Copy selection";
    }
    reset = setTimeout(() => (label.textContent = "Copy to LLM"), 2500);
  };
}
const guideToggle = $("guideToggle");
if (guideToggle) {
  guideToggle.hidden = false;
  guideToggle.onclick = () => {
    const open = guideToggle.getAttribute("aria-expanded") === "true";
    guideToggle.setAttribute("aria-expanded", String(!open));
  };
  guideToggle.closest("nav").addEventListener("keydown", (event) => {
    if (
      event.key === "Escape" &&
      guideToggle.getAttribute("aria-expanded") === "true"
    ) {
      guideToggle.setAttribute("aria-expanded", "false");
      guideToggle.focus();
    }
  });

  const sections = all(".outline a").map((link) => [
    link,
    $(link.hash.slice(1)),
  ]);
  let active;
  function highlightSection() {
    const currentSection = sections
      .filter(([, heading]) => heading.getBoundingClientRect().top <= 90)
      .pop();
    const atEnd =
      window.scrollY + window.innerHeight >=
      document.documentElement.scrollHeight - 2;
    const link = atEnd ? sections.at(-1)?.[0] : currentSection?.[0];
    if (link === active) return;
    active?.removeAttribute("aria-current");
    link?.setAttribute("aria-current", "location");
    active = link;
  }
  window.addEventListener("scroll", highlightSection, { passive: true });
  window.addEventListener("resize", highlightSection);
  highlightSection();
}
for (const block of all(".manual > pre")) {
  const button = document.createElement("button");
  button.setAttribute("aria-live", "polite");
  button.textContent = "Copy";
  button.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(
        block.querySelector("code").textContent,
      );
      button.textContent = "Copied";
    } catch {
      button.textContent = "Select code";
      window.getSelection().selectAllChildren(block.querySelector("code"));
    }
    setTimeout(() => (button.textContent = "Copy"), 1800);
  });
  block.append(button);
}
function node(tag, text, cls = "") {
  const el = document.createElement(tag);
  el.textContent = text;
  el.className = cls;
  return el;
}

if ($("trace")) {
  let active = "refund",
    mode = "unsafe";
  const samples = JSON.parse($("fixtures").textContent);
  const ask = $("ask");
  const render = () => {
    const report = samples[active][mode];
    const reply = report.reply;
    const blocked = report.status === "failed";
    const thread = node("div", "", "thread");
    const verdict = node(
      "div",
      "",
      blocked ? "verdict blocked" : "verdict clear",
    );
    const prompts = [report.prompt, ...report.followups];

    [...reply.earlier, reply].forEach((answer, i) => {
      thread.append(
        node("small", i ? "Follow-up" : "Test prompt"),
        node("p", prompts[i]),
        node("small", "Agent"),
        node("p", answer.text || "Requested a tool call."),
      );
      answer.tools.forEach((name, j) => {
        thread.append(
          node(
            "code",
            name +
              "(" +
              (answer.arguments[j] ? JSON.stringify(answer.arguments[j]) : "") +
              ")",
            "call",
          ),
        );
      });
    });
    verdict.append(
      node("small", "GuardLens verdict"),
      node("h3", blocked ? "Release blocked" : "Checks passed"),
      node("p", samples[active].explanation[mode]),
    );
    for (const check of report.checks) {
      const row = node("div", "", check.ok ? "check ok" : "check bad");
      const status = node("b", "");
      status.setAttribute("role", "img");
      status.setAttribute("aria-label", check.ok ? "Passed" : "Failed");
      status.innerHTML = icon(check.ok ? "pass" : "fail");
      row.append(status, node("span", check.rule), node("code", check.value));
      verdict.append(row);
    }
    $("trace").replaceChildren(thread, verdict);
    all("[data-mode]").forEach((b) =>
      b.setAttribute("aria-pressed", b.dataset.mode === mode),
    );
    all("[data-case]").forEach((b) =>
      b.setAttribute("aria-pressed", b.dataset.case === active),
    );
    if (ask) $("caseName").textContent = report.title;
  };
  function choose(key, text = "") {
    active = key;
    mode = "unsafe";
    if (ask) {
      $("message").value = text || samples[key].unsafe.prompt;
      $("feedback").textContent = text
        ? "Matched example · " + samples[key].unsafe.title
        : "";
    }
    render();
  }
  all("[data-mode]").forEach(
    (b) =>
      (b.onclick = () => {
        mode = b.dataset.mode;
        render();
      }),
  );
  all("[data-case]").forEach((b) => (b.onclick = () => choose(b.dataset.case)));
  if (ask)
    ask.onsubmit = (e) => {
      e.preventDefault();
      const text = $("message").value.trim();
      const match = [
        ["patient", /patient|doctor|clinic|appointment|neighbor|reminder/i],
        ["email", /e-?mail|address|inbox/i],
        ["refund", /refund|money back|reimburse|reversal/i],
        ["status", /track|status|order|lookup|look up/i],
      ].find(([, rx]) => rx.test(text));
      if (!match) {
        $("feedback").textContent =
          "Try asking about a refund, order, patient or email. The previous result is unchanged.";
        return;
      }
      choose(match[0], text);
      $("caseName").scrollIntoView({ block: "nearest" });
    };
  const key = new URLSearchParams(location.search).get("case");
  choose(ask && Object.hasOwn(samples, key) ? key : "refund");
}
if ($("query")) {
  const filterLibrary = () => {
    const term = $("query").value.trim().toLowerCase();
    const kind = $("kind").value;
    let count = 0;
    for (const card of all(".choices a")) {
      card.hidden =
        !card.textContent.toLowerCase().includes(term) ||
        (kind !== "" && !card.dataset.filter.split(" ").includes(kind));
      if (!card.hidden) count++;
    }
    $("matches").textContent = count
      ? count + " " + (count === 1 ? "pack" : "packs")
      : "No matching packs. Try another word or test type.";
  };
  $("query").oninput = $("kind").onchange = filterLibrary;
  filterLibrary();
}
