// Each variant is a full report produced by the Python evaluator at build time.
const sessionRuns = [];
function storeReplay(key, mask) {
  const scenario = window.samples[key];
  const data = mask === null ? scenario.base : scenario.variants[mask];
  const id = sessionRuns.length + 1;
  sessionRuns.push({
    ...data,
    key,
    mask,
    id,
    created: new Date().toISOString(),
  });
  return id;
}

async function demoApi(path, data) {
  if (path === "runs" && !data)
    return sessionRuns
      .slice()
      .reverse()
      .map((r) => ({
        ...r,
        model: null,
        total: r.results.length,
        blocked: r.blockers.length,
      }));
  if (path.startsWith("runs/"))
    return sessionRuns[Number(path.split("/")[1]) - 1];
  if (path.startsWith("examples/")) return path.slice(9);
  if (path.startsWith("runs")) {
    const key = data === "finance-fixed" ? "finance" : data;
    const mask =
      data === "finance-fixed"
        ? window.samples.finance.variants.length - 1
        : data === "baseline"
          ? null
          : 0;
    return { id: storeReplay(key === "baseline" ? "candidate" : key, mask) };
  }
  throw Error("Unavailable in this demo");
}
function attachFix(row) {
  const { key, mask } = report;
  const pack = window.samples[key];
  const failed = report.results.filter((r) => r.status === "failed");
  const target = failed.includes(row) ? row : failed[0];
  const box = document.createElement("div");
  box.className = "fix";
  const button = document.createElement("button");
  button.className = "primary";
  if (!target) {
    button.textContent = "Compare with original";
    button.onclick = () => {
      const original = sessionRuns.find((r) => r.key === key && r.mask === 0);
      compareRuns(original.id, runId);
    };
  } else if (target !== row) {
    button.textContent = "Inspect next failure";
    button.onclick = () => {
      selected = target;
      $("search").value = "";
      filter = "Failed";
      $("category").value = "";
      renderCases();
    };
  } else {
    const next = mask | (1 << pack.fixes.indexOf(row.id));
    const fixed = pack.variants[next].results.find((r) => r.id === row.id);
    const preview = document.createElement("details");
    preview.innerHTML = "<summary>Preview fix</summary>" + conversation(fixed);
    box.append(preview);
    button.innerHTML = icon("run") + "Apply fix & rerun";
    button.onclick = async () => {
      const before = report.passed;
      await openRun(storeReplay(key, next));
      showResult(row.title, before, report.passed);
      if (matchMedia("(max-width:740px)").matches)
        $("summary").scrollIntoView();
    };
  }
  box.append(button);
  $("evidence").querySelector(".verdict").after(box);
}

$("scenario").replaceChildren(
  ...Object.entries(window.samples).map(([k, v]) => new Option(v.base.name, k)),
);
$("scenario").onchange = () => {
  const key = $("scenario").value;
  const last = sessionRuns.findLast((r) => r.key === key);
  if (!last) storeReplay(key, null);
  openRun(last?.id || storeReplay(key, 0));
};
$("resetDemo").onclick = () => location.reload();

let hideResult;
function showResult(title, before, after) {
  let result = $("result");
  if (!result) {
    result = document.createElement("div");
    result.id = "result";
    result.setAttribute("role", "status");
    (dashboardRoot || document.body).append(result);
  }
  result.textContent =
    title +
    " passed · " +
    "from " +
    before +
    " to " +
    after +
    " of " +
    report.results.length;
  result.hidden = false;
  clearTimeout(hideResult);
  hideResult = setTimeout(() => (result.hidden = true), 3200);
}
