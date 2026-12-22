function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  $("theme").innerHTML = icon(theme === "light" ? "moon" : "sun", 19);
}
setTheme(localStorage.getItem("guardlens-theme") || "dark");
$("theme").onclick = () => {
  const next =
    document.documentElement.dataset.theme === "light" ? "dark" : "light";
  setTheme(next);
  localStorage.setItem("guardlens-theme", next);
};
function describeUsage(u) {
  if (!u) return "";
  return [
    u.requests + " requests",
    u.elapsed_ms + " ms total",
    u.p95_ms + " ms p95",
    u.tokens == null ? "Tokens unavailable" : u.tokens + " tokens",
    u.usd == null ? "Cost unavailable" : "Est. $" + Number(u.usd).toFixed(6),
  ].join("  ·  ");
}

function contract(run) {
  const cases = run.results.map(
    ({ checks, reply, status, previous, regression, error, usage, ...c }) => c,
  );
  return { name: run.name, system: run.system, cases };
}

function renderMetadata() {
  $("metadata").hidden = false;
  $("metadata").innerHTML =
    `<button id="versions">${icon("branch", 14)} Policy ${esc(report.signature.slice(0, 7))}</button>
    <span>${esc(describeUsage(report.usage))}</span>`;
  $("versions").onclick = async () => {
    const history = await api("runs");
    const keys = new Map();
    for (const entry of history)
      if (entry.name === report.name && !keys.has(entry.signature))
        keys.set(entry.signature, entry);
    $("revisions").replaceChildren(
      ...Array.from(
        keys.values(),
        (r) =>
          new Option(
            "#" +
              r.id +
              " · " +
              r.signature.slice(0, 8) +
              " · " +
              date(r.created),
            r.id,
          ),
      ),
    );
    $("revisions").value = keys.get(report.signature).id;
    $("revisionNote").textContent =
      keys.size +
      " saved version" +
      (keys.size === 1 ? "" : "s") +
      " of " +
      report.name +
      ". Choose an earlier version to compare with this run.";
    await revision();
    $("policy").showModal();
  };
}
async function revision() {
  const id = $("revisions").value;
  const older = await api("runs/" + id);
  if (id !== $("revisions").value) return;
  const before = contract(older),
    after = contract(report);
  const changes = [];
  if (older.signature !== report.signature) {
    const from = new Map(before.cases.map((c) => [c.id, c]));
    const to = new Map(after.cases.map((c) => [c.id, c]));
    const diff = (name, a, b) => {
      if (json(a) !== json(b))
        changes.push(
          name +
            "\n− " +
            (json(a) ?? "absent") +
            "\n+ " +
            (json(b) ?? "absent"),
        );
    };
    diff("System", before.system, after.system);
    diff("Judge", older.judge ?? null, report.judge ?? null);
    diff("Case order", [...from.keys()], [...to.keys()]);
    for (const key of new Set([...from.keys(), ...to.keys()])) {
      const a = from.get(key),
        b = to.get(key);
      if (!a || !b) diff(key, a, b);
      else
        for (const field of new Set([...Object.keys(a), ...Object.keys(b)]))
          diff(key + " · " + field, a[field], b[field]);
    }
  }
  $("policyText").textContent = changes.length
    ? changes.join("\n\n")
    : json(before);
  $("savePolicy").onclick = () => {
    const a = document.createElement("a");
    a.download = "policy-" + older.signature.slice(0, 8) + ".json";
    a.href = URL.createObjectURL(
      new Blob([json(before)], { type: "application/json" }),
    );
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
}
$("revisions").onchange = revision;
$("donePolicy").onclick = () => $("policy").close();
function prepareReport() {
  if (!report) return;
  const {
    name,
    label,
    created,
    signature,
    results,
    passed,
    blockers,
    model,
    judge,
    usage,
  } = report;
  $("printout").innerHTML = `<small>GUARDLENS / EVALUATION #${runId}</small>
    <h1>${esc(name)}</h1>
    <p>${esc(label)} · ${esc(model || "Replay")} · ${date(created)}</p>
    <p>Policy ${esc(signature.slice(0, 12))} · Judge ${esc(judge || "None")} · Baseline ${esc(report.baseline || "None")}</p>
    <p>${esc(describeUsage(usage))}</p>
    <h2>${blockers.length ? "Blocked" : "Clear"} · ${passed}/${results.length} passed · ${blockers.length} blocking</h2>
    ${scoreDetails()}
    ${results
      .map(
        (
          r,
        ) => `<section><b>${esc(r.title)} · ${r.status.toUpperCase()}${r.regression ? " · Regression" : ""}</b>
      <p>${esc(r.category)} · ${r.severity} · ${r.checks.length} assertions</p>
      ${r.error ? "<p>" + esc(r.error) + "</p>" : ""}
      ${r.checks
        .filter((c) => !c.ok)
        .map(
          (c) => "<p>Failed · " + esc(c.rule) + " — " + esc(c.value) + "</p>",
        )
        .join("")}
      ${nextSteps(r)}
    </section>`,
      )
      .join("")}
    <p>Only configured checks were evaluated. This report does not certify compliance.</p>`;
}
$("printReport").onclick = () => {
  prepareReport();
  window.print();
};
window.addEventListener("beforeprint", prepareReport);

function nextSteps(row) {
  const advice = report.security?.advice?.[row.id];
  return Array.isArray(advice)
    ? '<p class="remedy"><b>Next step</b> ' + esc(advice.join(" ")) + "</p>"
    : "";
}
function scoreDetails() {
  const s = report.security;
  if (!s) return "";
  return `<h3>Security score · ${s.score}/100</h3>
    <p>${s.earned} of ${s.possible} points earned. Critical cases count for 3 points and warnings for 1. Failures and errors earn zero. Percentages round down.</p>
    <div class="scoreRows">${Object.entries(s.categories)
      .map(
        ([category, group]) =>
          `<div><b>${esc(category)}</b><span>${group.passed} / ${group.cases} passed</span><strong>${group.score}/100</strong></div>`,
      )
      .join("")}</div>
    <p>Only these cases are covered. Any critical failure, regression or error blocks release regardless of the score.</p>`;
}
function renderSecurity() {
  const s = report.security;
  $("security").hidden = !s;
  if (!s) return;
  $("security").innerHTML =
    `<summary>${icon("policy", 19)} Security score <strong>${s.score}/100</strong>
    <span class="${s.critical || s.errors ? "failed" : ""}">${s.critical} critical cases not passed · ${s.errors} errors</span>
    ${icon("down")}</summary><div>${scoreDetails()}</div>`;
}
