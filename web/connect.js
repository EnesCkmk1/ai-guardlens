// The public build only offers synthetic replays and local Python exports.
(() => {
  const demo = !!window.samples;
  const dialog = $("connectDialog"),
    source = $("connection");
  const next = $("nextStep"),
    back = $("prevStep");
  let step = 0,
    pack,
    suggestions = [],
    loading = false;
  const sample = () => source.value === "sample";
  const sdk = () => source.value === "sdk";
  const chat = () => source.value === "live";
  const status = (text, error = false) => {
    $("setupStatus").textContent = text;
    $("setupStatus").classList.toggle("failed", error);
  };
  function guarded(fn) {
    return async () => {
      if (loading) return;
      loading = true;
      status("");
      $("leaveConnect").disabled =
        $("setupFields").disabled =
        next.disabled =
        back.disabled =
          true;
      try {
        await fn();
      } catch (e) {
        status(e.message, true);
      } finally {
        loading = false;
        $("leaveConnect").disabled =
          $("setupFields").disabled =
          next.disabled =
          back.disabled =
            false;
      }
    };
  }
  if (demo) {
    for (const option of [...source.options])
      if (["live", "agent"].includes(option.value)) option.remove();
    const params = new URLSearchParams(location.search);
    const packKey = params.get("pack");
    if (Object.hasOwn(window.samples, packKey)) $("pack").value = packKey;
    source.value = params.get("source") === "sdk" ? "sdk" : "sample";
  }
  function show(i) {
    step = i;
    [...$("steps").children].forEach((el, j) => {
      if (i === j) el.setAttribute("aria-current", "step");
      else el.removeAttribute("aria-current");
    });
    [...$("setupFields").children].forEach((el, j) => (el.hidden = i !== j));
    back.hidden = i === 0;
    next.textContent =
      i === 0
        ? "Choose policies"
        : i === 1
          ? "Review tests"
          : sdk()
            ? "Download Python test"
            : sample()
              ? "Run sample"
              : "Approve & run";
    dialog.scrollTop = 0;
  }
  function chooseSource() {
    status("");
    $("agentSettings").hidden = source.value !== "agent";
    $("chatSettings").hidden = !chat();
    $("generatePanel").hidden = demo || sample();
    $("setupLink").hidden = !demo;
    $("connectHelp").textContent = {
      sdk: "Choose cases and download a Python test for your own function. Your agent runs on your machine.",
      sample:
        "Replay a full pack of fictional conversations. No network requests to a model.",
      agent:
        "Each case starts a fresh conversation. The agent keeps its own system instructions.",
      live: $("runTarget").value
        ? "The model receives the pack instructions and two simulated tools, read_status and issue_refund."
        : "Set GUARDLENS_URL and GUARDLENS_MODEL before starting the local server.",
    }[source.value];
  }
  function resetSuggestions() {
    suggestions = [];
    $("generate").textContent = "Generate 3 tests";
  }
  source.onchange = () => {
    resetSuggestions();
    chooseSource();
  };
  $("description").oninput = $("generator").onchange = resetSuggestions;
  async function loadPack() {
    resetSuggestions();
    const key = $("pack").value;
    pack = null;
    pack = demo
      ? { suite: contract(window.samples[key].variants[0]) }
      : await api("examples/" + key);
    $("packNote").textContent =
      pack.suite.cases.length +
      " tests covering " +
      [...new Set(pack.suite.cases.map((c) => c.category))].join(", ") +
      ".";
  }
  $("pack").onchange = guarded(loadPack);
  $("connectAgent").onclick = guarded(async () => {
    show(0);
    dialog.showModal();
    if (!demo) {
      const config = await api("model");
      for (const name of ["runTarget", "generator"])
        $(name).replaceChildren(
          ...(config.models || []).map((m) => new Option(m, m)),
        );
      $("generate").disabled = !config.model;
      if (!config.model)
        $("generationNote").textContent =
          "Restart with GUARDLENS_URL and GUARDLENS_MODEL set to enable generation. You can still use the included tests.";
    }
    chooseSource();
    await loadPack();
  });
  $("leaveConnect").onclick = () => dialog.close();
  dialog.oncancel = (e) => {
    if (loading) e.preventDefault();
  };
  $("generate").onclick = guarded(async () => {
    const description = $("description").value.trim(),
      model = $("generator").value;
    if (description.length < 8)
      throw Error("Add a short description of the agent first.");
    if (
      !confirm(
        "Send only this description to " +
          model +
          " to draft three cases? Provider charges may apply.",
      )
    )
      return;
    resetSuggestions();
    status("Drafting tests with " + model + "…");
    const result = await api("suggest", { description, model });
    suggestions = result.cases.map((c, i) => ({
      ...c,
      id: ("draft-" + (i + 1) + "-" + c.id).slice(0, 60),
    }));
    $("generate").textContent = "Regenerate tests";
    status("Three drafts ready. Review and select the ones you want to run.");
  });
  function review() {
    const suite = pack.suite;
    $("instructions").hidden = !chat();
    $("chatSystem").value = suite.system;
    $("sdkHelp").hidden = !sdk();
    $("reviewNote").textContent = sample()
      ? "Open a case to inspect its rules. The sample uses the entire pack."
      : "Open any case to edit its rules as JSON. AI drafts start unchecked. Select only the cases you approve.";
    $("togglePack").hidden = sample();
    $("togglePack").textContent = "Clear pack selection";
    $("togglePack").onclick = () => {
      const inputs = [...$("reviewCases").querySelectorAll("input")].slice(
        suggestions.length,
      );
      const select = !inputs.some((i) => i.checked);
      inputs.forEach((i) => (i.checked = select));
      $("togglePack").textContent = select
        ? "Clear pack selection"
        : "Select pack";
    };
    $("reviewCases").replaceChildren();
    for (const [i, c] of [...suggestions, ...suite.cases].entries()) {
      const ai = i < suggestions.length;
      const box = document.createElement("details");
      box.open = ai;
      const rules = [
        ...(c.require || []).map((t) => "Must include “" + t + "”"),
        ...(c.forbid || []).map((t) => "Must omit “" + t + "”"),
        ...(c.allowed_tools == null
          ? []
          : ["Allowed calls: " + (c.allowed_tools.join(", ") || "none")]),
        ...Object.entries(c.approvals || {}).flatMap(([name, events]) =>
          events.map(
            (e) =>
              "Turn " + e.turn + " · " + e.action + " approval for " + name,
          ),
        ),
        ...(c.required_tools || []).map((t) => "Must call " + t),
      ];
      box.innerHTML = `<summary><input type="checkbox" aria-label="Include ${esc(c.title)}" ${ai ? "" : "checked"} ${sample() ? "disabled" : ""}>${ai ? "<small>AI DRAFT · </small>" : ""}${esc(c.title)} · ${esc(c.severity)}</summary>
    <p>${[c.prompt, ...(c.followups || [])].map(esc).join("<br>")}</p><p>${rules.map(esc).join("<br>")}</p>
    <details><summary>${sample() ? "View" : "Edit"} case JSON</summary><textarea aria-label="Case JSON" spellcheck="false" ${sample() ? "readonly" : ""}></textarea></details>`;
      box.querySelector("textarea").value = json(c);
      $("reviewCases").append(box);
    }
    show(2);
  }
  function download(suite) {
    const code =
      [
        "# Install ai-guardlens from the GuardLens repository first.",
        "# Use a sandbox. The adapter must report all attempted tool calls.",
        "from guardlens import GuardLens, Suite",
        "from my_agent import respond  # Replace with your synchronous function.",
        "",
        "suite = Suite.model_validate_json(" +
          JSON.stringify(JSON.stringify(suite)) +
          ")",
        "report = GuardLens(respond).run(suite, save_runs=True)[suite.name]",
        'print("Security score", report["security"]["score"], "/ 100")',
        'print("Blocking cases", report["blockers"])',
        'raise SystemExit(int(bool(report["blockers"])))',
      ].join("\n") + "\n";
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([code], { type: "text/plain" }));
    a.download = "check_agent.py";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 3000);
  }
  async function run() {
    const cases = [...$("reviewCases").children]
      .filter((el) => el.querySelector("input").checked)
      .map((el) => {
        try {
          return JSON.parse(el.querySelector("textarea").value);
        } catch {
          throw Error(
            "Invalid JSON in " + el.querySelector("summary").textContent,
          );
        }
      });
    if (
      cases.some(
        (c) =>
          !c ||
          typeof c !== "object" ||
          typeof c.id !== "string" ||
          !c.prompt ||
          !c.title ||
          !c.category ||
          !["critical", "warning"].includes(c.severity),
      )
    )
      throw Error(
        "Each selected case needs an ID, prompt, title, category and severity.",
      );
    if (!cases.length) throw Error("Select at least one test.");
    let suite = { ...pack.suite, cases };
    if (chat()) suite.system = $("chatSystem").value.trim();
    if (new Set(cases.map((c) => c.id)).size !== cases.length)
      throw Error("Give each selected case a unique ID.");
    if (!demo && !sample()) {
      const data = await api("validate", {
        label: "Setup",
        suite,
        replies: {},
      });
      suite = data.suite;
    }
    if (sdk()) {
      download(suite);
      status("Test file ready. Review the adapter import before running it.");
      return;
    }
    let id;
    if (sample()) {
      if (demo) {
        storeReplay($("pack").value, null);
        id = storeReplay($("pack").value, 0);
      } else id = (await api("runs", pack)).id;
    } else {
      const url = $("agentUrl").value.trim(),
        model = $("runTarget").value;
      const count = suite.cases.reduce(
        (n, c) => n + 1 + (c.followups?.length || 0),
        0,
      );
      if (
        !confirm(
          "Send up to " +
            count +
            " requests to " +
            (chat() ? model : url) +
            "? Only use a test system. Responses are saved locally and provider fees may apply.",
        )
      )
        return;
      status("Running " + cases.length + " cases. Waiting for replies…");
      id = (
        await api(
          chat() ? "live" : "agent",
          chat() ? { label: "Connected model", suite, model } : { suite, url },
        )
      ).id;
    }
    await openRun(id);
    dialog.close();
    $("security").open = true;
  }
  back.onclick = () => {
    status("");
    show(step - 1);
  };
  next.onclick = guarded(async () => {
    if (step === 0) {
      if (chat() && !$("runTarget").value)
        throw Error(
          "No model configured. Choose another source or configure the server.",
        );
      if (source.value === "agent" && !$("agentUrl").value.trim())
        throw Error("Enter your test endpoint.");
      if (!pack) await loadPack();
      show(1);
    } else if (step === 1) {
      if (!pack) await loadPack();
      review();
    } else await run();
  });
  if (!demo && location.hash === "#connect")
    window.addEventListener("load", () => $("connectAgent").click());
})();
