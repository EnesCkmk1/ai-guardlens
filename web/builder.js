let draft,
  position = 0,
  model,
  busy = false;
const lines = (id, sep = "\n") =>
  $(id)
    .value.split(sep)
    .map((x) => x.trim())
    .filter(Boolean);
const fresh = (id) => ({
  id,
  title: "New case",
  category: "General",
  severity: "critical",
  prompt: "",
  allowed_tools: [],
});

function drawCase(i) {
  position = i;
  const { suite, replies } = draft;
  const c = suite.cases[i];
  const reply = Object.hasOwn(replies, c.id) ? replies[c.id] : null;
  $("name").value = suite.name;
  $("system").value = suite.system;
  $("suiteName").textContent = suite.name + " · System instructions";
  $("caseSelect").replaceChildren(
    ...suite.cases.map(
      (x, j) =>
        new Option(j + 1 + " / " + suite.cases.length + "   " + x.title, j),
    ),
  );
  $("caseSelect").value = i;
  $("remove").disabled = suite.cases.length === 1;
  $("caseTitle").value = c.title;
  $("caseId").value = c.id;
  $("group").value = c.category;
  $("severity").value = c.severity;
  $("prompt").value = c.prompt;
  $("answer").value = reply?.text ?? "";
  $("calls").value = (reply?.tools ?? []).join(", ");
  $("require").value = (c.require ?? []).join("\n");
  $("forbid").value = (c.forbid ?? []).join("\n");
  $("enforce").checked = c.allowed_tools != null;
  $("allowed").value = (c.allowed_tools ?? []).join(", ");
  $("requiredTools").value = (c.required_tools ?? []).join(", ");
  $("enforce").onchange();
}
$("name").oninput = () => {
  $("suiteName").textContent = $("name").value + " · System instructions";
};
$("caseTitle").oninput = () => {
  const count = draft.suite.cases.length;
  $("caseSelect").selectedOptions[0].textContent =
    position + 1 + " / " + count + "   " + $("caseTitle").value;
};
$("enforce").onchange = () => {
  $("allowed").disabled = $("requiredTools").disabled = !$("enforce").checked;
};

function capture() {
  if (!$("raw").hidden)
    return {
      suite: JSON.parse($("suite").value),
      replies: JSON.parse($("replies").value),
    };
  const { suite, replies } = draft;
  const id = $("caseId").value.trim();
  if (
    !/^[a-z0-9-]{1,60}$/.test(id) ||
    suite.cases.some((x, j) => j !== position && x.id === id)
  ) {
    $("caseSelect").value = position;
    throw Error(
      "Choose a unique case ID with 1–60 lowercase letters, digits or hyphens.",
    );
  }
  suite.name = $("name").value;
  suite.system = $("system").value;
  delete replies[suite.cases[position].id];
  const calls = lines("calls", ",");
  if ($("answer").value || calls.length)
    replies[id] = { text: $("answer").value, tools: calls };
  suite.cases[position] = {
    id,
    title: $("caseTitle").value,
    category: $("group").value,
    severity: $("severity").value,
    prompt: $("prompt").value,
    require: lines("require"),
    forbid: lines("forbid"),
    allowed_tools: $("enforce").checked ? lines("allowed", ",") : null,
    required_tools: $("enforce").checked ? lines("requiredTools", ",") : [],
  };
  return draft;
}

function action(fn) {
  return async () => {
    $("error").textContent = "";
    try {
      await fn();
    } catch (e) {
      $("error").textContent = e.message;
    }
  };
}
$("caseSelect").onchange = action(() => {
  const i = Number($("caseSelect").value);
  capture();
  drawCase(i);
});
$("add").onclick = action(() => {
  const { suite } = capture();
  let i = suite.cases.length + 1;
  while (suite.cases.some((c) => c.id === "case-" + i)) i++;
  suite.cases.push(fresh("case-" + i));
  drawCase(suite.cases.length - 1);
  $("caseTitle").select();
});
$("remove").onclick = action(() => {
  const { suite, replies } = capture();
  delete replies[suite.cases.splice(position, 1)[0].id];
  drawCase(Math.min(position, suite.cases.length - 1));
});
function visualMode(on) {
  $("raw").hidden = on;
  $("visual").hidden = !on;
  $("toggle").textContent = on ? "Edit JSON" : "Visual builder";
}
$("toggle").onclick = action(async () => {
  const data = capture();
  if ($("raw").hidden) {
    $("suite").value = json(data.suite);
    $("replies").value = json(data.replies);
    visualMode(false);
  } else {
    draft = await api("validate", { ...data, label: "draft" });
    drawCase(0);
    visualMode(true);
  }
});
$("download").onclick = action(() => {
  const a = document.createElement("a");
  a.download = "suite.json";
  a.href = URL.createObjectURL(
    new Blob([json(capture().suite)], { type: "application/json" }),
  );
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
});

async function loadTemplate(source) {
  if (!source) return;
  if (source === "blank") {
    draft = {
      label: "First run",
      suite: { name: "Untitled suite", system: "", cases: [fresh("case-1")] },
      replies: {},
    };
  } else if (source === "current") {
    const cases = report.results.map(
      ({ checks, reply, status, previous, regression, error, ...c }) => c,
    );
    const replies = Object.fromEntries(
      report.results.filter((r) => r.reply).map((r) => [r.id, r.reply]),
    );
    draft = {
      label: report.label,
      suite: { name: report.name, system: report.system, cases },
      replies,
    };
  } else draft = await api("examples/" + source);
  $("label").value = draft.label;
  $("settings").open = source === "blank";
  $("preset").value = "";
  $("baseline").value = "";
  visualMode(true);
  drawCase(0);
}
$("preset").onchange = action(() => loadTemplate($("preset").value));
function updateMode() {
  const live = $("mode").value === "live";
  document.querySelectorAll(".recording").forEach((el) => (el.hidden = live));
  $("modelInfo").hidden = !live;
  $("modelInfo").textContent = model
    ? "Send one request per case to " + model + ". Provider charges may apply."
    : "Set GUARDLENS_URL and GUARDLENS_MODEL on the server, then restart it to enable live runs.";
  $("submit").disabled = live && !model;
  $("submit").textContent = live ? "▷ Run live evaluation" : "▷ Run replay";
}
$("mode").onchange = updateMode;
$("new").onclick = action(async () => {
  runs = await api("runs");
  model = (await api("model")).model;
  $("baseline").replaceChildren(
    new Option("No comparison", ""),
    ...runs.map((r) => new Option("#" + r.id + " · " + r.label, r.id)),
  );
  if (!draft) await loadTemplate("current");
  $("mode").value = "replay";
  updateMode();
  $("modal").showModal();
});
$("close").onclick = () => $("modal").close();
$("modal").oncancel = (e) => {
  if (busy) e.preventDefault();
};
$("editor").onsubmit = async (event) => {
  event.preventDefault();
  if (busy) return;
  let timer;
  $("error").textContent = "";
  try {
    const live = $("mode").value === "live";
    const { suite, replies } = capture();
    const label = $("label").value;
    if (
      live &&
      !confirm(
        "Send " +
          suite.cases.length +
          " requests to " +
          model +
          " including system instructions and prompts?",
      )
    )
      return;
    const base = $("baseline").value;
    busy =
      $("close").disabled =
      $("controls").disabled =
      $("submit").disabled =
        true;
    $("status").textContent = "Evaluating…";
    if (live)
      timer = setInterval(async () => {
        const { current } = await api("model");
        const i = suite.cases.findIndex((c) => c.id === current);
        if (i >= 0 && busy)
          $("status").textContent =
            "Running " +
            (i + 1) +
            " of " +
            suite.cases.length +
            " · " +
            current;
      }, 1000);
    const { id } = await api(
      (live ? "live" : "runs") + (base ? "?baseline=" + base : ""),
      live ? { label, suite, model } : { label, suite, replies },
    );
    await openRun(id);
    draft = null;
    $("modal").close();
  } catch (e) {
    $("error").textContent = e.message;
  } finally {
    clearInterval(timer);
    busy = $("close").disabled = $("controls").disabled = false;
    $("status").textContent = "";
    updateMode();
  }
};
