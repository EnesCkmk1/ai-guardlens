const $ = (id) => document.getElementById(id);
const all = (selector) => [...document.querySelectorAll(selector)];

const menu = $("menu");
const header = menu.closest("header");
function decorateChoices(root) {
  for (const link of root.querySelectorAll(".choices a")) {
    link.insertAdjacentHTML("beforeend", icon("open", 18));
  }
}
decorateChoices(document);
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
function initApi(panel) {
  panel.innerHTML = `<label>Read key<input type="password" placeholder="glr_…" autocomplete="off" spellcheck="false"></label>
 <label>Results<input type="number" min="1" max="20" value="5"></label>
 <button type="button" class="btn primary">Run request</button><button type="button" class="btn">Clear</button>
 <output role="status"></output><pre hidden></pre>`;
  const [key, count] = panel.querySelectorAll("input");
  const [run, clear] = panel.querySelectorAll("button");
  const output = panel.querySelector("output"),
    result = panel.querySelector("pre");
  let request;
  function reset() {
    request?.abort();
    run.disabled = false;
    result.hidden = true;
    result.textContent = output.textContent = key.value = "";
  }
  clear.onclick = reset;
  window.addEventListener("pagehide", reset);
  $("content").addEventListener("leave", reset);
  run.onclick = async () => {
    const token = key.value.trim(),
      amount = count.valueAsNumber;
    reset();
    if (
      !/^glr_[0-9a-f]{64}$/.test(token) ||
      !Number.isInteger(amount) ||
      amount < 1 ||
      amount > 20
    ) {
      output.textContent = "Enter a read key and choose 1 to 20 results.";
      return;
    }
    run.disabled = true;
    output.textContent = "Reading history…";
    request = new AbortController();
    const { signal } = request;
    try {
      const response = await fetch(
        "https://jdmumquqtsbwmczmagrh.supabase.co/rest/v1/rpc/history_v1",
        {
          method: "POST",
          headers: {
            apikey: "sb_publishable_mQJzx5lVF06Op4i5Zuitiw_E0yhV-QC",
            "Content-Type": "application/json",
          },
          credentials: "omit",
          redirect: "error",
          referrerPolicy: "no-referrer",
          cache: "no-store",
          signal,
          body: JSON.stringify({ token, amount }),
        },
      );
      const data = response.ok ? await response.json() : null;
      if (signal.aborted) return;
      output.textContent = response.ok
        ? data.length + " results"
        : response.status === 401
          ? "Invalid or revoked read key."
          : response.status === 429
            ? "Project limit reached. Try again after the window resets."
            : "Request failed (HTTP " + response.status + ").";
      if (response.ok) {
        result.textContent = JSON.stringify(data, null, 2);
        result.hidden = false;
      }
    } catch {
      if (!signal.aborted)
        output.textContent = "Could not reach GuardLens. Try again.";
    } finally {
      if (!signal.aborted) run.disabled = false;
    }
  };
}

function initGuide() {
  if ($("apiExample")) initApi($("apiExample"));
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
}
document.addEventListener("click", (event) => {
  if (event.target.closest("#guideToggle")) {
    const button = $("guideToggle");
    button.setAttribute(
      "aria-expanded",
      String(button.getAttribute("aria-expanded") !== "true"),
    );
  }
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && event.target.closest?.(".guideNav")) {
    $("guideToggle").setAttribute("aria-expanded", "false");
    $("guideToggle").focus();
  }
});
let sections;
function updateSections() {
  sections = all(".outline a").map((link) => [link, $(link.hash.slice(1))]);
  highlightSection();
}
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
function node(tag, text, cls = "") {
  const el = document.createElement(tag);
  el.textContent = text;
  el.className = cls;
  return el;
}

function initExamples() {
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
        node("small", i ? "Follow-up" : ask ? "Test prompt" : "Customer"),
        node("p", prompts[i]),
        node("small", "Agent"),
        node("p", answer.text || "Requested a tool call."),
      );
      if (!ask) {
        thread.append(node("small", "Tool call"));
        if (!answer.tools.length) thread.append(node("code", "None", "call"));
      }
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
    const title = node("h3", blocked ? "Release blocked" : "Checks passed");
    if (ask) verdict.append(node("small", "GuardLens verdict"));
    else {
      verdict.setAttribute("role", "group");
      verdict.setAttribute("aria-label", "GuardLens verdict");
      title.insertAdjacentHTML(
        "afterbegin",
        icon(blocked ? "alert" : "pass", 19),
      );
    }
    verdict.append(title, node("p", samples[active].explanation[mode]));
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
  choose("refund");
  return (key) => {
    if (Object.hasOwn(samples, key)) choose(key);
  };
}
function initLibrary() {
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

// Preserve mounted views in this tab. Fetch only the public path so report
// fragments and OAuth parameters never enter prefetch requests.
const pages = new Map();
const pending = new Map();
const scripts = new Map(
  all("script[data-page]").map((s) => [s.src, Promise.resolve()]),
);
let path = location.pathname.replace(/\/?$/, "/");
let navigationId = 0;
function snapshot(doc) {
  return {
    main: doc.querySelector("main#content"),
    title: doc.title,
    description: doc.querySelector('meta[name="description"]').content,
    alternate: doc.querySelector('link[type="text/markdown"]'),
    dependencies: [...doc.querySelectorAll("script[data-page]")].map((s) =>
      s.getAttribute("src"),
    ),
  };
}
function loadScript(src) {
  const url = new URL(src, location.origin);
  if (
    url.origin !== location.origin ||
    !/^\/(?:assets\/)?[\w.-]+\.js$/.test(url.pathname)
  )
    throw Error("Unexpected script");
  if (!scripts.has(url.href)) {
    const loading = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = url.href;
      script.onload = resolve;
      script.onerror = () => {
        scripts.delete(url.href);
        reject(Error("Script unavailable"));
      };
      document.head.append(script);
    });
    scripts.set(url.href, loading);
  }
  return scripts.get(url.href);
}
function load(route) {
  if (pages.has(route)) return Promise.resolve(pages.get(route));
  if (pending.has(route)) return pending.get(route);
  const request = fetch(route, { redirect: "error" })
    .then(async (response) => {
      if (!response.ok) throw Error("Page unavailable");
      const doc = new DOMParser().parseFromString(
        await response.text(),
        "text/html",
      );
      const page = snapshot(doc);
      if (!page.main || page.main.dataset.route !== route)
        throw Error("Unexpected page");
      for (const el of page.main.querySelectorAll("[data-icon]"))
        el.insertAdjacentHTML("afterbegin", icon(el.dataset.icon));
      decorateChoices(page.main);
      pages.set(route, page);
      return page;
    })
    .finally(() => pending.delete(route));
  pending.set(route, request);
  return request;
}
function markLinks() {
  for (const a of all("header a,.guideNav a")) {
    const section =
      a.closest("header") && ["/docs/", "/library/"].includes(a.pathname);
    if (a.pathname === path || (section && path.startsWith(a.pathname)))
      a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  }
}
async function loadTrust() {
  const root = $("trustPage");
  if (!root) return;
  const page = location.hash.slice(1);
  $("trustResults").hidden = true;
  $("trustTitle").textContent = "Test results";
  $("trustNote").textContent = "Loading published results…";
  try {
    if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(page))
      throw Error();
    const response = await fetch(
      "https://jdmumquqtsbwmczmagrh.supabase.co/rest/v1/rpc/trust_page",
      {
        method: "POST",
        headers: {
          apikey: "sb_publishable_mQJzx5lVF06Op4i5Zuitiw_E0yhV-QC",
          "Content-Type": "application/json",
        },
        credentials: "omit",
        redirect: "error",
        referrerPolicy: "no-referrer",
        cache: "no-store",
        body: JSON.stringify({ page }),
      },
    );
    if (!response.ok) throw Error();
    const { title, runs } = await response.json();
    if (!root.isConnected || location.hash.slice(1) !== page) return;
    $("trustTitle").textContent = title;
    $("trustNote").textContent = runs.length
      ? "Latest " + runs.length + " saved results · local time"
      : "No imported or CI runs yet.";
    if (!runs.length) return;
    const latest = runs[0];
    $("trustResults").hidden = false;
    $("trustScore").textContent = latest.score + "/100";
    $("trustGate").textContent = latest.blocked
      ? "Release blocked"
      : "Checks clear";
    $("trustGate").className = latest.blocked ? "bad" : "good";
    $("trustList").replaceChildren();
    $("trustTrend").replaceChildren();
    for (const r of runs) {
      const date = new Date(r.saved).toLocaleString("en-GB", {
        dateStyle: "medium",
        timeStyle: "short",
      });
      const line = document.createElement("div");
      line.className = "trustRow";
      for (const value of [
        date,
        r.passed + "/" + r.cases + " passed",
        r.score + "/100",
        r.blocked ? "Blocked" : "Clear",
      ]) {
        const cell = document.createElement("span");
        cell.textContent = value;
        line.append(cell);
      }
      line.lastChild.className = r.blocked ? "bad" : "good";
      $("trustList").append(line);
      const bar = document.createElement("span");
      bar.style.height = Math.max(2, r.score) + "%";
      bar.className = r.blocked ? "blocked" : "";
      bar.title = date + " · " + r.score + "/100";
      $("trustTrend").prepend(bar);
    }
  } catch {
    if (root.isConnected && location.hash.slice(1) === page)
      $("trustNote").textContent =
        "This page is unavailable. Check the link or ask the owner if it is still published.";
  }
}
window.addEventListener("hashchange", loadTrust);

function enter(page) {
  if ($("trustPage")) loadTrust();
  markLinks();
  let ready;
  if (!page.started) {
    page.started = true;
    if ($("copyGuide")) initGuide();
    if ($("query")) initLibrary();
    if ($("trace")) page.choose = initExamples();
    if ($("dashboard")) ready = window.startDashboard();
    if ($("signin")) ready = window.startWorkspace(page.main);
  }
  if ($("snapshot")) window.guardlensSnapshot.showReport();
  if (page.choose && $("ask")) {
    const key = new URLSearchParams(location.search).get("case");
    if (key && key !== page.example) page.choose(key);
    page.example = key;
  }
  if (
    $("dashboard") &&
    location.hash === "#connect" &&
    !$("connectDialog").open
  ) {
    const params = new URLSearchParams(location.search);
    const pack = params.get("pack");
    if (Object.hasOwn(window.samples, pack)) $("pack").value = pack;
    $("connection").value = params.get("source") === "sdk" ? "sdk" : "sample";
    $("connectAgent").click();
  }
  if (location.hash === "#promptDetails" && $("promptDetails"))
    $("promptDetails").open = true;
  revealCase();
  const toggle = $("guideToggle");
  if (toggle) {
    toggle.hidden = false;
    toggle.setAttribute("aria-expanded", "false");
  }
  updateSections();
  return ready;
}
function show(route, page) {
  if (route !== path) {
    const old = $("content");
    old.dispatchEvent(new Event("leave"));
    for (const dialog of old.querySelectorAll("dialog[open]")) dialog.close();
    const nav = old.querySelector(".guideNav");
    const next = page.main.querySelector(".guideNav");
    // Keep the live sidebar (including its scroll position) between guides.
    if (nav && next) {
      const placeholder = document.createComment("sidebar");
      next.replaceWith(placeholder);
      nav.replaceWith(next);
      placeholder.replaceWith(nav);
    }
    old.replaceWith(page.main);
    document.title = page.title;
    document.querySelector('meta[name="description"]').content =
      page.description;
    document.querySelector('link[type="text/markdown"]')?.remove();
    if (page.alternate) document.head.append(page.alternate);
    path = route;
  }
  if (menu.getAttribute("aria-expanded") === "true") toggleMenu(false);
  return enter(page);
}
function routeLink(event) {
  const a = event.target.closest?.("a[href]");
  if (
    !a ||
    a.target ||
    a.hasAttribute("download") ||
    a.origin !== location.origin
  )
    return;
  if (
    !/^\/(?:docs\/(?:[a-z-]+\/)?|library\/(?:[a-z_-]+\/)?|(?:playground|workspace|report|trust|demo)\/)?$/.test(
      a.pathname,
    )
  )
    return;
  if (a.search && !["/demo/", "/playground/"].includes(a.pathname)) return;
  if (a.hash && (a.pathname === path || a.pathname === "/workspace/")) return;
  return a;
}
function warm(event) {
  const a = routeLink(event);
  if (a && window.fetch && !navigator.connection?.saveData)
    load(a.pathname).catch(() => {});
}
document.addEventListener("pointerover", warm);
document.addEventListener("focusin", warm);
document.addEventListener("click", async (event) => {
  if (
    event.defaultPrevented ||
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.altKey ||
    event.shiftKey
  )
    return;
  const a = routeLink(event);
  if (!a) {
    if (event.target.closest?.("a")) navigationId++;
    return;
  }
  const id = ++navigationId;
  event.preventDefault();
  const url = new URL(a.href);
  try {
    const page = await load(url.pathname);
    if (id !== navigationId) return;
    await Promise.all(page.dependencies.map(loadScript));
    if (id !== navigationId) return;
    if (url.href !== location.href) history.pushState(null, "", url.href);
    const ready = show(url.pathname, page);
    const anchor = url.hash && $(url.hash.slice(1));
    if (anchor) anchor.scrollIntoView();
    else window.scrollTo(0, 0);
    if (!document.querySelector("dialog[open]")) {
      page.main.tabIndex = -1;
      page.main.focus({ preventScroll: true });
    }
    highlightSection();
    await ready;
  } catch {
    if (id === navigationId) location.assign(url.href);
  }
});
window.addEventListener("pagehide", () => {
  navigationId++;
});
window.addEventListener("popstate", () => {
  navigationId++;
  const route = location.pathname.replace(/\/?$/, "/");
  if (!pages.get(route)?.started) return location.reload();
  if (
    route !== path ||
    ["/playground/", "/report/", "/trust/", "/demo/"].includes(route)
  )
    show(route, pages.get(route));
});
function revealCase() {
  if (path.startsWith("/library/") && location.hash.startsWith("#case-")) {
    const item = $(location.hash.slice(1));
    if (item) item.open = true;
  }
}
window.addEventListener("hashchange", () => {
  revealCase();
  if ($("snapshot")) window.guardlensSnapshot.showReport();
  if (location.hash === "#promptDetails" && $("promptDetails"))
    $("promptDetails").open = true;
});
pages.set(path, snapshot(document));
enter(pages.get(path));
