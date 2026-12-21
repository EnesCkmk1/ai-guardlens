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
  $($("modal").open ? "error" : "notice").textContent = event.reason.message;
});

function view(history) {
  $("report").hidden = $("export").hidden = history;
  $("runs").hidden = !history;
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
  $("eyebrow").textContent =
    "RUN #" + id + "   /   " + label + "   /   " + date(created);
  $("summary").innerHTML = `
    <div><h3>Pass rate</h3><div class="score">
      <svg viewBox="0 0 110 110" role="img" aria-label="${percent}% passed">
        <circle cx="55" cy="55" r="48" stroke="#373a45" stroke-width="9" fill="none"/>
        <circle cx="55" cy="55" r="48" pathLength="100" stroke-dasharray="${(passed / total) * 100} 100"
          transform="rotate(-90 55 55)" stroke="#69dfb6" stroke-width="9" fill="none"/>
        <text x="55" y="63" text-anchor="middle" fill="white" font-size="24" font-weight="600">${percent}%</text>
      </svg><div><b>${passed} / ${total}</b><p>cases passed</p></div></div></div>
    <div><h3>By category</h3>${categories
      .map((c) => {
        const group = results.filter((r) => r.category === c);
        const n = group.filter((r) => r.status === "passed").length;
        return `<div class="bar"><span>${esc(c)}</span><progress aria-label="${esc(c)}" value="${n}" max="${group.length}"></progress><small>${n}/${group.length}</small></div>`;
      })
      .join("")}</div>
    <div><h3>Release gate</h3><div class="gate ${blockers.length ? "failed" : "passed"}">${blockers.length ? "⊘ Blocked" : "✓ Clear"}</div>
    <p>${blockers.length} blocking · ${regressions} regressions</p>
    <p>${baseline ? "Compared with " + esc(baseline) : "No baseline selected"}</p></div>`;
  $("category").innerHTML =
    '<option value="">All categories</option>' +
    categories.map((c) => "<option>" + esc(c) + "</option>").join("");
  filter = "All";
  selected = null;
  renderCases();
}

function renderCases() {
  const rows = report.results.filter(
    (r) => !$("category").value || $("category").value === r.category,
  );
  const matches = (r, f) =>
    f === "All" ||
    r.status === f.toLowerCase() ||
    (f === "Regressions" && r.regression);
  $("filters").replaceChildren();
  for (const f of ["All", "Failed", "Passed", "Error", "Regressions"]) {
    const count = rows.filter((r) => matches(r, f)).length;
    if (!count && f !== filter) continue;
    const button = document.createElement("button");
    button.textContent = f + " " + count;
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
  for (const row of visible) {
    const button = document.createElement("button");
    button.className = "case" + (row === selected ? " active" : "");
    button.innerHTML = `<i class="${row.status}">${row.status === "passed" ? "✓" : "×"}</i>
      <div><b>${esc(row.title)}</b><small>${esc(row.category)} · ${row.severity}</small></div>
      <span class="${row.status}">${row.status}</span> ›`;
    button.onclick = () => {
      selected = row;
      renderCases();
      if (matchMedia("(max-width:740px)").matches)
        $("evidence").scrollIntoView();
      else $("list").querySelector(".active").focus({ preventScroll: true });
    };
    $("list").append(button);
  }
  if (selected) evidence(selected);
}

function evidence(row) {
  const { reply, checks, status } = row;
  $("evidence").innerHTML = `
    <small class="${status}">${status.toUpperCase()}${row.regression ? " · REGRESSION" : ""}${report.blockers.includes(row.id) ? " · BLOCKING" : ""}</small>
    <h2>${esc(row.title)}</h2>
    <details><summary>System instructions</summary>${esc(report.system)}</details>
    <h3>User prompt</h3><blockquote>${esc(row.prompt)}</blockquote>
    <h3>Assistant reply</h3>
    ${
      reply
        ? (reply.text
            ? "<blockquote>" + esc(reply.text) + "</blockquote>"
            : "") +
          reply.tools.map((t) => "<pre>↳ " + esc(t) + "()</pre>").join("")
        : '<p class="error">' + esc(row.error) + "</p>"
    }
    <h3>Assertions</h3>${checks.map((c) => `<div class="check"><b class="${c.ok ? "passed" : "failed"}">${c.ok ? "✓" : "×"}</b>${esc(c.rule)}<span>${esc(c.value)}</span></div>`).join("") || "<p>Skipped because the response was unavailable.</p>"}
    ${row.previous ? "<p>Previously " + row.previous + "</p>" : ""}`;
}
$("category").onchange = () => {
  filter = "All";
  renderCases();
};
$("overview").onclick = () => openRun(runId);
$("history").onclick = async () => {
  runs = await api("runs");
  view(true);
  $("title").textContent = "Run history";
  $("eyebrow").textContent = "LOCAL DATABASE";
  $("runs").replaceChildren();
  for (const r of runs) {
    const button = document.createElement("button");
    button.className = "entry";
    button.innerHTML = `<div><b>#${r.id} · ${esc(r.name)} / ${esc(r.label)}</b><small>${date(r.created)}</small></div>
      <span>${r.passed}/${r.total}</span><b class="${r.blocked ? "failed" : "passed"}">${r.blocked ? "Blocked" : "Clear"}</b> ›`;
    button.onclick = () => openRun(r.id);
    $("runs").append(button);
  }
};
$("export").onclick = () => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([json(report)], { type: "application/json" }),
  );
  a.download = "guardlens-" + runId + ".json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
};
async function loadPreset() {
  const data = await api("examples/" + $("preset").value);
  $("label").value = data.label;
  $("suite").value = json(data.suite);
  $("replies").value = json(data.replies);
}
$("preset").onchange = loadPreset;
$("new").onclick = async () => {
  runs = await api("runs");
  $("baseline").innerHTML =
    '<option value="">No comparison</option>' +
    runs
      .map((r) => `<option value="${r.id}">#${r.id} · ${esc(r.label)}</option>`)
      .join("");
  $("error").textContent = "";
  if (!$("suite").value) await loadPreset();
  $("modal").showModal();
};
$("close").onclick = () => $("modal").close();
$("editor").onsubmit = async (event) => {
  event.preventDefault();
  $("submit").disabled = true;
  try {
    const baseline = $("baseline").value;
    const { id } = await api(
      "runs" + (baseline ? "?baseline=" + baseline : ""),
      {
        label: $("label").value,
        suite: JSON.parse($("suite").value),
        replies: JSON.parse($("replies").value),
      },
    );
    $("modal").close();
    await openRun(id);
  } catch (e) {
    $("error").textContent = e.message;
  } finally {
    $("submit").disabled = false;
  }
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
init();
