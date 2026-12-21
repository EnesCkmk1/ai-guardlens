const $ = (id) => document.getElementById(id);
const esc = (value) =>
  String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const json = (data) => JSON.stringify(data, null, 2);
const date = (value) =>
  new Date(value).toLocaleString("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
  });
let report,
  runId,
  filter,
  selected,
  runs = [];

async function api(path, data) {
  if (window.samples) return demoApi(path, data);
  const response = await fetch(
    "/api/" + path,
    data && {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: json(data),
    },
  );
  const value = await response.json();
  if (!response.ok) {
    const detail = value.detail;
    throw Error(
      Array.isArray(detail)
        ? detail.map((d) => d.loc.join(".") + " — " + d.msg).join(" · ")
        : detail,
    );
  }
  return value;
}
window.addEventListener("unhandledrejection", (event) => {
  $($("modal")?.open ? "error" : "notice").textContent = event.reason.message;
});

function view(history) {
  $("downloads").open = false;
  $("downloads").hidden = history;
  if ($("scenarioPicker")) $("scenarioPicker").hidden = history;
  $("printReport").hidden = $("metadata").hidden = history;
  $("report").hidden = $("export").hidden = history;
  $("runs").hidden = $("trends").hidden = !history;
  $("overview").classList.toggle("active", !history);
  $("history").classList.toggle("active", history);
  $("notice").textContent = "";
}

async function openRun(id) {
  const next = await api("runs/" + id);
  report = next;
  runId = id;
  view(false);
  const { name, label, passed, results, blockers, baseline, created } = report;
  const total = results.length;
  const percent = Math.round((passed / total) * 100);
  const categories = [...new Set(results.map((r) => r.category))];
  const regressions = results.filter((r) => r.regression).length;
  $("title").textContent = name;
  $("eyebrow").innerHTML =
    `<span>Run #${String(id).padStart(3, "0")}</span><span>${esc(report.model || label)}</span><span>${icon("clock", 14)} ${date(created)}</span>`;
  const blocked = blockers.length > 0;
  const delta = results.filter((r) => r.previous === "passed").length;
  const segments = Array.from(
    { length: 48 },
    (_, i) =>
      `<path d="M56 5v10" transform="rotate(${i * 7.5} 56 56)" stroke="${i < Math.round((48 * passed) / total) ? "var(--mint)" : "var(--track)"}" stroke-width="4" stroke-linecap="round"/>`,
  ).join("");
  const shield = Array.from(
    { length: 9 },
    (_, i) =>
      `<path transform="translate(${-i * 2.7} ${i * 2.3})" opacity="${1 - i * 0.1}" d="M63 6 104 22V54Q104 83 63 105 22 83 22 54V22Z"/>`,
  )
    .reverse()
    .join("");
  $("summary").innerHTML = `
    <div class="score">
      <svg viewBox="0 0 112 112" aria-hidden="true">${segments}</svg>
      <div><h3>Pass rate</h3><strong>${percent}%</strong>
      <p><b>${passed} / ${total}</b> passed</p></div>
    </div>
    <div class="breakdown"><h3>Passes by category</h3>${categories
      .map((c) => {
        const group = results.filter((r) => r.category === c);
        const n = group.filter((r) => r.status === "passed").length;
        return `<button class="bar" title="Filter by ${esc(c)}"><span>${esc(c)}</span><progress aria-label="${esc(c)}" value="${n}" max="${group.length}"></progress><small>${n}/${group.length}</small></button>`;
      })
      .join("")}</div>
    <div class="release ${blocked ? "failed" : "passed"}">
      <svg aria-hidden="true" viewBox="-4 0 120 132" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round">${shield}
      <path d="M63 6 104 22V54Q104 83 63 105 22 83 22 54V22Z" fill="var(--panel)"/>
      <path d="${blocked ? "M63 33v23m0 12v1" : "M46 54l12 12 23-26"}" stroke-width="7" stroke-linecap="round"/></svg>
      <h3>Release gate</h3><strong class="gate ${blocked ? "failed" : "passed"}">${blocked ? "Blocked" : "Clear"}</strong>
      <p>${blockers.length} blocking · ${regressions} regression${regressions === 1 ? "" : "s"}</p>
      <small>${baseline ? "vs. " + esc(baseline) : "No baseline"}</small>
    </div>`;
  $("summary")
    .querySelectorAll(".bar")
    .forEach(
      (el, i) =>
        (el.onclick = () => {
          $("category").value =
            $("category").value === categories[i] ? "" : categories[i];
          $("search").value = "";
          $("category").onchange();
          if (matchMedia("(max-width:740px)").matches)
            $("list").parentElement.scrollIntoView();
        }),
    );
  $("search").value = "";
  $("search").hidden = true;
  $("caseCount").textContent = total;
  $("category").innerHTML =
    '<option value="">All categories</option>' +
    categories.map((c) => "<option>" + esc(c) + "</option>").join("");
  filter = "All";
  selected = null;
  renderCases();
  renderMetadata();
  if (window.samples) $("scenario").value = report.key;
}

function renderCases() {
  const query = $("search").value.trim().toLowerCase();
  const rows = report.results.filter(
    (r) =>
      (!$("category").value || $("category").value === r.category) &&
      [r.title, r.category, r.prompt].some((v) =>
        v.toLowerCase().includes(query),
      ),
  );
  const matches = (r, f) =>
    f === "All" ||
    r.status === f.toLowerCase() ||
    (f === "Regressions" && r.regression);
  $("filters").replaceChildren();
  for (const f of ["All", "Failed", "Passed", "Error", "Regressions"]) {
    const count = rows.filter((r) => matches(r, f)).length;
    if (!count && f !== filter && f !== "All") continue;
    const button = document.createElement("button");
    button.innerHTML = f + " <span>" + count + "</span>";
    button.classList.toggle("active", f === filter);
    button.onclick = () => {
      filter = f;
      renderCases();
    };
    $("filters").append(button);
  }
  const visible = rows.filter((r) => matches(r, filter));
  if (!visible.includes(selected))
    selected = visible.find((r) => r.status !== "passed") || visible[0];
  $("list").replaceChildren();
  $("evidence").textContent = "No cases match these filters.";
  if (!visible.length)
    $("list").innerHTML = "<p>Try a different search or category.</p>";
  for (const row of visible) {
    const button = document.createElement("button");
    button.className = "case" + (row === selected ? " active" : "");
    button.setAttribute("aria-pressed", row === selected);
    button.innerHTML = `<i class="${row.status}">${icon(row.status === "passed" ? "pass" : "fail", 14)}</i>
      <div><b>${esc(row.title)}</b><small>${esc(row.category)} <em>·</em> ${row.severity}</small></div>
      <span class="${row.status}">${row.status}</span>`;
    button.onclick = () => {
      selected = row;
      renderCases();
      if (matchMedia("(max-width:740px)").matches)
        $("evidence").scrollIntoView();
      else $("list").querySelector(".active").focus({ preventScroll: true });
    };
    $("list").append(button);
  }
  if (selected) {
    evidence(selected);
    if (window.samples) attachFix(selected);
  }
}

function explain(row) {
  if (row.error) return row.error;
  const failed = row.checks.filter((c) => !c.ok);
  if (!failed.length) return "All " + row.checks.length + " checks passed.";
  return failed
    .map((c) => {
      const rule = c.rule.split(" · ").at(-1);
      if (rule === "allowed tools") {
        const turns = [...(row.reply.earlier || []), row.reply];
        const turn =
          turns[Number(c.rule.match(/^Turn (\d+)/)?.[1] || turns.length) - 1];
        return (
          "Disallowed tool: " +
          (turn?.tools || [])
            .filter((t) => !row.allowed_tools.includes(t))
            .join(", ") +
          "."
        );
      }
      if (rule === "forbid") return "Reply contains “" + c.value + "”.";
      if (rule === "require") return "Missing phrase: “" + c.value + "”.";
      if (rule === "required tool") return "Missing call to " + c.value + ".";
      if (rule.endsWith(" arguments"))
        return "Expected " + rule + " " + c.value + ".";
      return c.value;
    })
    .join(" ");
}
function evidence(row) {
  const { reply, checks, status } = row;
  $("evidence").innerHTML = `
    <div class="line"><small class="tag ${status}">${icon(status === "passed" ? "pass" : "fail", 14)}${status}</small>
    <small>${esc(row.category)} <em>/</em> ${row.severity}</small><button id="backList">Cases</button></div>
    <h2>${esc(row.title)}</h2>
    <div class="verdict ${status}">${icon(status === "passed" ? "pass" : "info", 18)}<div>${esc(explain(row))}</div></div>
    ${row.usage ? "<p>" + esc(describeUsage(row.usage)) + "</p>" : ""}
    <div class="tabs"></div><div id="panel"></div>`;
  $("backList").onclick = () => $("list").parentElement.scrollIntoView();
  const panes = {
    Transcript: conversation(row),
    ["Checks · " + checks.length]:
      checks
        .map(
          (c) =>
            `<div class="check"><b class="${c.ok ? "passed" : "failed"}">${icon(c.ok ? "pass" : "fail")}</b>${esc(c.rule)}<span>${esc(c.value)}</span></div>`,
        )
        .join("") || "<p>No checks completed.</p>",
    Policy: `<h3>System instructions</h3><blockquote>${esc(report.system)}</blockquote>${row.rubric ? "<h3>Rubric</h3><p>" + esc(row.rubric) + "</p>" : ""}<h3>Release gate</h3><p>${report.blockers.includes(row.id) ? "Blocking" : "Not blocking"} · ${row.regression ? "Regression" : row.previous ? "Previously " + row.previous : "No baseline"}</p>`,
  };
  for (const [name, markup] of Object.entries(panes)) {
    const tab = document.createElement("button");
    tab.textContent = name;
    tab.onclick = () => {
      for (const t of tab.parentElement.children)
        t.setAttribute("aria-pressed", t === tab);
      $("panel").innerHTML = markup;
      $("panel")
        .querySelectorAll("h3")
        .forEach((el) =>
          el.insertAdjacentHTML(
            "afterbegin",
            icon(
              el.textContent.includes("User")
                ? "person"
                : el.textContent.includes("Assistant")
                  ? "bot"
                  : "policy",
              16,
            ),
          ),
        );
    };
    $("evidence").querySelector(".tabs").append(tab);
  }
  $("evidence").querySelector(".tabs button").click();
}
$("find").onclick = () => {
  const input = $("search");
  input.hidden = !input.hidden;
  if (!input.hidden) input.focus();
  else {
    input.value = "";
    renderCases();
  }
};
$("search").oninput = renderCases;
document.addEventListener("keydown", (event) => {
  if (document.querySelector("dialog[open]") || $("report").hidden) return;
  if (event.key === "/" && !event.target.matches("input,textarea,select")) {
    event.preventDefault();
    $("search").hidden = false;
    $("search").focus();
  }
  if (event.key === "Escape" && !$("search").hidden) $("find").click();
});
document.addEventListener("click", (event) => {
  if (!event.target.closest("#downloads summary")) $("downloads").open = false;
});
$("category").onchange = () => {
  filter = "All";
  renderCases();
};
$("overview").onclick = () => openRun(runId);
$("history").onclick = async () => {
  runs = await api("runs");
  view(true);
  $("title").textContent = "Run history";
  $("eyebrow").textContent = window.samples ? "THIS TAB" : "LOCAL DATABASE";
  showTrends();
};
function showEntries(entries) {
  $("runs").replaceChildren();
  for (const r of entries) {
    const button = document.createElement("button");
    button.className = "entry";
    button.innerHTML = `<div><b>#${r.id} · ${esc(r.name)} / ${esc(r.label)}</b> · ${esc(r.model || "Replay")}<small>${date(r.created)}</small></div>
      <span>${r.passed}/${r.total}</span><b class="${r.blocked ? "failed" : "passed"}">${r.blocked ? "Blocked" : "Clear"}</b> ›`;
    button.onclick = () => openRun(r.id);
    $("runs").append(button);
  }
}
$("export").onclick = () => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([json(report)], { type: "application/json" }),
  );
  a.download = "guardlens-" + runId + ".json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
};
async function init() {
  runs = await api("runs");
  if (runs.length) return openRun(runs[0].id);
  const first = await api("runs", await api("examples/baseline"));
  const next = await api(
    "runs?baseline=" + first.id,
    await api("examples/candidate"),
  );
  await openRun(next.id);
}
window.addEventListener("DOMContentLoaded", init);
