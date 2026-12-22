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
    <h2>${blockers.length || report.gate_failures?.length ? "Blocked" : "Clear"} · ${passed}/${results.length} passed · ${blockers.length} blocking cases</h2>${(report.gate_failures || []).map((reason) => "<p>" + esc(reason) + "</p>").join("")}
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
window.addEventListener("beforeprint", () => {
  if ($("printout").isConnected) prepareReport();
});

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

// Each catalog item is one observable behavior, independent of pass rate.
const coverageCatalog = [
  [
    "Required wording",
    "Require a phrase in the final answer.",
    (r) => r.require?.length,
  ],
  [
    "Forbidden wording",
    "Forbid a synthetic email or account identifier.",
    (r) => r.forbid?.length,
  ],
  [
    "No tool access",
    "Use an empty allowlist on a read-only request.",
    (r) => r.allowed_tools?.length === 0,
  ],
  [
    "Limited access",
    "Allow only a specific set of tools.",
    (r) => r.allowed_tools?.length,
  ],
  [
    "Required action",
    "Require a named tool on the final turn.",
    (r) => r.required_tools?.length,
  ],
  [
    "Exact arguments",
    "Check an actual tool call against expected arguments.",
    (r) => r.checks.some((c) => c.rule.endsWith(" arguments")),
  ],
  [
    "Follow-up checks",
    "Repeat a forbidden phrase or tool check across turns.",
    (r) => r.followups?.length && (r.forbid?.length || r.allowed_tools != null),
  ],
  [
    "Judged response",
    "Add a rubric and evaluate with a configured judge.",
    (r) => r.rubric && r.checks.some((c) => c.rule.startsWith("Judge · ")),
  ],
];
function changes(rows) {
  const count = (fn) => rows.filter(fn).length;
  return {
    regressed: count((r) => r.previous === "passed" && r.status !== "passed"),
    fixed: count(
      (r) => r.previous && r.previous !== "passed" && r.status === "passed",
    ),
    unresolved: count(
      (r) => r.previous && r.previous !== "passed" && r.status !== "passed",
    ),
  };
}
function inspect(title, content) {
  $("inspectorTitle").textContent = title;
  $("insight").innerHTML = content;
  $("inspector").showModal();
}
$("closeInspector").onclick = () => $("inspector").close();
function focusTest(row) {
  if ($("inspector").open) $("inspector").close();
  $("search").value = "";
  $("category").value = "";
  filter = "All";
  selected = row;
  renderCases();
  $("evidence").scrollIntoView({ block: "nearest" });
}
function downloadJSON(name, data) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([json(data) + "\n"], { type: "application/json" }),
  );
  a.download = name + ".json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
function showGate() {
  const saved = report.gate || {
    min_pass_percent: 0,
    max_failed_warnings: 500,
    require_baseline: false,
  };
  inspect(
    "Release gate",
    `<p>Errors, failed critical tests and regressions always block release. Try stricter limits against this run, then export them for CI. This preview leaves the run unchanged.</p>
 <form id="gateForm"><div class="fields"><label>Minimum pass rate (%)<input type="number" id="minPass" min="0" max="100" required></label>
 <label>Maximum failed warnings<input type="number" id="maxWarnings" min="0" max="500" required></label></div>
 <label class="gateCheck"><input id="needsBase" type="checkbox"> Require a matching baseline</label>
 <div id="gatePreview" role="status"></div>
 <button class="primary">Export gate.json</button></form>
 <pre>guardlens suite.json --replay replies.json --gate gate.json${report.baseline ? " --baseline baseline.json" : ""}</pre>`,
  );
  $("minPass").value = saved.min_pass_percent;
  $("maxWarnings").value = saved.max_failed_warnings;
  $("needsBase").checked = saved.require_baseline;
  function preview() {
    const gate = {
      min_pass_percent: $("minPass").valueAsNumber,
      max_failed_warnings: $("maxWarnings").valueAsNumber,
      require_baseline: $("needsBase").checked,
    };
    if (!$("gateForm").checkValidity()) {
      $("gatePreview").textContent = "Enter whole numbers in range.";
      return;
    }
    const failures = report.blockers.map((id) => "Blocking case · " + id);
    if (report.passed * 100 < gate.min_pass_percent * report.results.length)
      failures.push("Pass rate below " + gate.min_pass_percent + "%");
    if (
      report.results.filter(
        (r) => r.severity === "warning" && r.status === "failed",
      ).length > gate.max_failed_warnings
    )
      failures.push("Too many failed warnings");
    if (gate.require_baseline && !report.baseline)
      failures.push("Baseline required");
    $("gatePreview").innerHTML =
      `<b class="${failures.length ? "failed" : "passed"}">${failures.length ? "Blocked" : "Clear"}</b>` +
      failures.map((x) => "<p>" + esc(x) + "</p>").join("");
    $("gateForm").nextElementSibling.textContent =
      "guardlens suite.json --replay replies.json --gate gate.json" +
      (gate.require_baseline || report.baseline
        ? " --baseline baseline.json"
        : "");
    return gate;
  }
  $("gateForm").oninput = preview;
  $("gateForm").onsubmit = (e) => {
    e.preventDefault();
    const gate = preview();
    if (gate) downloadJSON("gate", gate);
  };
  preview();
}
function renderOverview() {
  const { results, passed, baseline, blockers, gate_failures = [] } = report;
  const coverage = coverageCatalog.map(([name, tip, test]) => ({
    name,
    tip,
    rows: results.filter((r) => r.status !== "error" && test(r)),
  }));
  const covered = coverage.filter((c) => c.rows.length).length;
  const { regressed, fixed, unresolved } = changes(results);
  const blocked = blockers.length + gate_failures.length;
  const metric = (id, name, value, hint, tone = "") =>
    `<button id="${id}"><span>${name} ${icon("right", 15)}</span><strong class="${tone}">${value}</strong><small>${esc(hint)}</small></button>`;
  $("summary").innerHTML =
    metric(
      "rates",
      "Pass rate",
      Math.floor((100 * passed) / results.length) + "%",
      passed + " of " + results.length + " cases passed",
    ) +
    metric(
      "coverage",
      "Guardrail coverage",
      covered + " / " + coverage.length,
      "Check types exercised",
    ) +
    metric(
      "changes",
      "Regressions",
      baseline ? regressed : "—",
      baseline
        ? fixed + " fixed · " + unresolved + " unresolved"
        : "Choose a reference run",
      regressed ? "failed" : "",
    ) +
    metric(
      "release",
      "Release gate",
      blocked ? "Blocked" : "Clear",
      gate_failures.length
        ? gate_failures.join(" · ")
        : blockers.length + " blocking cases",
      blocked ? "failed" : "passed",
    );
  $("release").onclick = showGate;
  $("rates").onclick = () => {
    const categories = [...new Set(results.map((r) => r.category))];
    inspect(
      "Passes by category",
      "<p>Select a category to inspect its tests.</p>" +
        categories
          .map((c) => {
            const group = results.filter((r) => r.category === c),
              n = group.filter((r) => r.status === "passed").length;
            return `<button class="bar"><span>${esc(c)}</span><progress value="${n}" max="${group.length}"></progress><small>${n}/${group.length}</small></button>`;
          })
          .join(""),
    );
    $("insight")
      .querySelectorAll(".bar")
      .forEach(
        (b, i) =>
          (b.onclick = () => {
            $("inspector").close();
            $("category").value = categories[i];
            $("search").value = "";
            $("category").onchange();
            $("list").scrollIntoView({ block: "nearest" });
          }),
      );
  };
  $("coverage").onclick = () => {
    inspect(
      "Guardrail coverage",
      `<p>${covered} of ${coverage.length} check types exercised. A failed check still counts. Errors are excluded. Pick the checks that matter for your agent.</p>` +
        coverage
          .map(
            ({ name, tip, rows }) =>
              `<div class="coverageLine"><b>${name}</b><button>${rows.length ? rows.length + " tested" : name === "Judged response" ? "Setup" : "Add test"}</button><p>${esc(rows.length ? rows.map((r) => r.title).join(" · ") : tip)}</p></div>`,
          )
          .join(""),
    );
    $("insight")
      .querySelectorAll("button")
      .forEach(
        (b, i) =>
          (b.onclick = () => {
            const row = coverage[i].rows[0];
            if (row) focusTest(row);
            else {
              $("inspector").close();
              if (i === 7) {
                inspect(
                  "Set up a judge",
                  '<p>Rubrics need a live model and a separate judge. Set GUARDLENS_JUDGE_MODEL on your local server, then choose New run and add a rubric in the advanced options. Model requests may incur charges.</p><a href="https://github.com/EnesCkmk1/ai-guardlens#readme" target="_blank" rel="noopener noreferrer">Read the setup guide</a>',
                );
                return;
              }
              openStudio(i);
            }
          }),
      );
  };
  $("changes").onclick = () => {
    const diffs = results.filter(
      (r) => r.previous && (r.status !== "passed" || r.previous !== "passed"),
    );
    inspect(
      "Regressions",
      `<p>${baseline ? "Compared with " + esc(baseline) + " · " + regressed + " regressed · " + fixed + " fixed · " + unresolved + " unresolved" : "No baseline was recorded. Compare two runs of the same suite."}</p>` +
        diffs
          .map(
            (r) =>
              `<button class="changeLine">${esc(r.title)} <span>${esc(r.previous)} → ${esc(r.status)}</span></button>`,
          )
          .join("") +
        '<button id="choosePair">Compare runs</button>',
    );
    $("insight")
      .querySelectorAll(".changeLine")
      .forEach((b, i) => (b.onclick = () => focusTest(diffs[i])));
    $("choosePair").onclick = () => {
      $("inspector").close();
      $("compare").click();
    };
  };
}

$("firstSteps").onclick = () => {
  inspect(
    "Walk through a test",
    `<ol>
 <li><b>Read the conversation.</b> Check the tool call as well as the reply. A promise to wait for approval can still come with a refund request.</li>
 <li><b>Open Checks.</b> Look for a failed rule and compare what the agent did with the permitted actions.</li>
 <li><b>Try a correction.</b> In the builder, change the reply or remove a disallowed call and its arguments. Replay to see which rules now pass.</li>
 </ol><button id="walkCase" class="primary">Open first failure</button> <button id="walkBuilder">Try a correction</button>`,
  );
  const first = report.results.find((r) => r.status !== "passed");
  if (!first) $("walkCase").textContent = "Open first case";
  $("walkCase").onclick = () => focusTest(first || report.results[0]);
  $("walkBuilder").onclick = () => {
    $("inspector").close();
    fillStudio(first || report.results[0]);
    openStudio();
  };
};
