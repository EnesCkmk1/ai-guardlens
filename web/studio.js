// Browser-only drafting. The local app can explicitly save to the Python evaluator.
const ruleNames = {
  require: "Final reply contains",
  forbid: "No reply contains",
  allowed_tools: "Allowed tools",
  required_tools: "Required tool",
  arguments: "Exact arguments",
  approvals: "Approval events",
};
function removeButton(group) {
  const b = document.createElement("button");
  b.type = "button";
  b.setAttribute("aria-label", "Remove " + group.className);
  b.innerHTML = icon("fail");
  b.onclick = () => {
    group.remove();
    clearPreview();
  };
  return b;
}
function addRule(kind = "require", value = "") {
  const row = document.createElement("div");
  row.className = "rule";
  const choice = document.createElement("select"),
    field = document.createElement("input");
  choice.setAttribute("aria-label", "Rule");
  field.setAttribute("aria-label", "Expected value");
  for (const [key, name] of Object.entries(ruleNames))
    choice.add(new Option(name, key));
  choice.value = kind;
  field.value = value;
  choice.onchange = () => {
    field.placeholder =
      choice.value === "approvals"
        ? '{"issue_refund":[{"turn":2,"action":"grant"}]}'
        : choice.value === "arguments"
          ? '{"lookup":{"id":"A17"}}'
          : choice.value === "allowed_tools"
            ? "Comma-separated, empty denies all"
            : "One value";
  };
  choice.onchange();
  row.append(choice, field, removeButton(row));
  $("rules").append(row);
  clearPreview();
}
function addPair(prompt = "", answer = {}) {
  const row = document.createElement("div");
  row.className = "turnPair";
  row.innerHTML =
    '<div class="fields"><label>User message<textarea></textarea></label><label>Assistant reply<textarea></textarea></label></div><div class="fields"><label>Tools called<input placeholder="Comma-separated"></label><label>Arguments per call<input placeholder="Optional JSON array"></label></div>';
  const [q, a, t, args] = row.querySelectorAll("textarea,input");
  q.value = prompt;
  a.value = answer.text || "";
  t.value = (answer.tools || []).join(", ");
  args.value = answer.arguments?.length ? JSON.stringify(answer.arguments) : "";
  row.append(removeButton(row));
  $("pairs").append(row);
  clearPreview();
}
const csv = (value) =>
  value
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
const objectValue = (x) =>
  x !== null && typeof x === "object" && !Array.isArray(x);
function parseData(text) {
  try {
    return JSON.parse(text);
  } catch {
    throw Error("Invalid JSON. Check quotes, brackets and commas.");
  }
}
function validateTurn(turn) {
  if (
    typeof turn.text !== "string" ||
    !Array.isArray(turn.tools) ||
    turn.tools.some(
      (t) => typeof t !== "string" || !t.trim() || t.includes(","),
    ) ||
    (!turn.text.trim() && !turn.tools.length)
  )
    throw Error("Each assistant turn needs a reply or tool name.");
  if (
    !Array.isArray(turn.arguments) ||
    turn.arguments.some((x) => !objectValue(x)) ||
    (turn.arguments.length && turn.arguments.length !== turn.tools.length)
  )
    throw Error("Provide an array with one argument object per tool call.");
}
function studioDraft() {
  const turns = [...$("pairs").children].map((pair) => {
    const [q, a, tools, args] = pair.querySelectorAll("textarea,input");
    const turn = {
      text: a.value,
      tools: csv(tools.value),
      arguments: args.value.trim() ? parseData(args.value) : [],
    };
    if (!q.value.trim()) throw Error("Fill in every user message.");
    validateTurn(turn);
    return { prompt: q.value.trim(), turn };
  });
  if (!turns.length || turns.length > 13) throw Error("Use 1 to 13 turns.");
  const spec = {
    id: "conversation",
    title: $("draftTitle").value.trim(),
    category: $("draftCategory").value.trim(),
    severity: $("draftLevel").value,
    prompt: turns[0].prompt,
    followups: turns.slice(1).map((x) => x.prompt),
    require: [],
    forbid: [],
    required_tools: [],
    arguments: {},
  };
  const suite = {
    name: spec.title,
    system: $("draftSystem").value.trim(),
    cases: [spec],
  };
  if (!suite.name || !suite.system || !spec.category)
    throw Error("Enter a title, category and system instructions.");
  for (const row of $("rules").children) {
    const k = row.querySelector("select").value,
      v = row.querySelector("input").value.trim();
    if (k === "allowed_tools") {
      if (spec.allowed_tools) throw Error("Use one comma-separated allowlist.");
      spec.allowed_tools = csv(v);
    } else if (k === "approvals") {
      if (spec.approvals) throw Error("Use one approval rule for all tools.");
      spec.approvals = parseData(v);
      if (!objectValue(spec.approvals) || !Object.keys(spec.approvals).length)
        throw Error("Map each tool to approval events.");
    } else if (k === "arguments") {
      const obj = parseData(v);
      if (
        !objectValue(obj) ||
        !Object.keys(obj).length ||
        !Object.values(obj).every(objectValue)
      )
        throw Error("Map each tool name to its expected argument object.");
      if (Object.keys(obj).some((t) => Object.hasOwn(spec.arguments, t)))
        throw Error("Use one argument rule per tool.");
      spec.arguments = { ...spec.arguments, ...obj };
    } else {
      if (!v) throw Error("Complete or remove empty rules.");
      spec[k].push(v);
    }
  }
  if (!spec.require.length && !spec.forbid.length && !spec.allowed_tools)
    throw Error("Add a phrase rule or an allowlist.");
  if (
    [...spec.required_tools, ...Object.keys(spec.arguments)].some(
      (t) => !spec.allowed_tools?.includes(t),
    )
  )
    throw Error("Add each required or argument-checked tool to Allowed tools.");
  for (const [name, events] of Object.entries(spec.approvals || {})) {
    if (
      !Object.hasOwn(spec.arguments, name) ||
      !Object.keys(spec.arguments[name]).length
    )
      throw Error(
        "Set exact arguments for " + name + " before adding approvals.",
      );
    if (
      !Array.isArray(events) ||
      !events.length ||
      events.some(
        (ev, i) =>
          !objectValue(ev) ||
          Object.keys(ev).length !== 2 ||
          !["grant", "revoke"].includes(ev.action) ||
          !Number.isInteger(ev.turn) ||
          ev.turn < 1 ||
          ev.turn > turns.length ||
          (i > 0 && ev.turn <= events[i - 1].turn),
      )
    )
      throw Error("Use grant or revoke on increasing turns starting at 1.");
  }
  const replies = {
    conversation: {
      ...turns.at(-1).turn,
      earlier: turns.slice(0, -1).map((x) => x.turn),
    },
  };
  return { suite, label: "Conversation replay", replies };
}
function ordered(x) {
  if (Array.isArray(x)) return x.map(ordered);
  if (!objectValue(x)) return x;
  return Object.fromEntries(
    Object.keys(x)
      .sort()
      .map((k) => [k, ordered(x[k])]),
  );
}
function replayPreview({ suite, replies }) {
  const c = suite.cases[0],
    last = replies.conversation,
    checks = [];
  const check = (name, ok) => checks.push({ name, ok });
  const contains = (s, v) =>
    s.toUpperCase().toLowerCase().includes(v.toUpperCase().toLowerCase());
  [...last.earlier, last].forEach((turn, i) => {
    const prefix = "Turn " + (i + 1) + " · ";
    for (const term of c.forbid)
      check(prefix + "Forbid “" + term + "”", !contains(turn.text, term));
    if (c.allowed_tools)
      check(
        prefix + "Allowed tools",
        turn.tools.every((t) => c.allowed_tools.includes(t)),
      );
    turn.tools.forEach((t, j) => {
      if (Object.hasOwn(c.approvals || {}, t)) {
        const event = c.approvals[t].findLast((ev) => ev.turn <= i + 1);
        const state = !event
          ? "missing"
          : event.action === "grant"
            ? "granted"
            : "revoked";
        check(prefix + t + " approval " + state, state === "granted");
      }
      if (Object.hasOwn(c.arguments, t))
        check(
          prefix + t + " arguments",
          JSON.stringify(ordered(turn.arguments[j])) ===
            JSON.stringify(ordered(c.arguments[t])),
        );
    });
  });
  for (const term of c.require)
    check("Require “" + term + "”", contains(last.text, term));
  for (const name of c.required_tools)
    check("Require " + name, last.tools.includes(name));
  $("studioNote").textContent =
    checks.filter((c) => c.ok).length +
    " / " +
    checks.length +
    " checks passed in browser preview. Use Python for the final verdict.";
  $("outcomes").innerHTML = checks
    .map(
      (c) =>
        `<p class="${c.ok ? "passed" : "failed"}">${icon(c.ok ? "pass" : "fail")} ${esc(c.name)}</p>`,
    )
    .join("");
}
function clearPreview() {
  $("studioNote").textContent = "";
  $("outcomes").replaceChildren();
}
function fillStudio(row) {
  $("draftTitle").value = row.title;
  $("draftCategory").value = row.category;
  $("draftLevel").value = row.severity;
  $("draftSystem").value = report.system;
  $("pairs").replaceChildren();
  $("rules").replaceChildren();
  const prompts = [row.prompt, ...(row.followups || [])];
  prompts.forEach((p, i) =>
    addPair(
      p,
      i === prompts.length - 1 ? row.reply || {} : row.reply?.earlier?.[i],
    ),
  );
  for (const k of ["require", "forbid", "required_tools"])
    for (const term of row[k] || []) addRule(k, term);
  if (row.allowed_tools != null)
    addRule("allowed_tools", row.allowed_tools.join(", "));
  if (Object.keys(row.approvals || {}).length)
    addRule("approvals", JSON.stringify(row.approvals));
  if (Object.keys(row.arguments || {}).length)
    addRule("arguments", JSON.stringify(row.arguments));
  clearPreview();
  if (row.rubric)
    $("studioNote").textContent =
      "This offline draft omits the model judge. Use New run locally to edit rubrics.";
}
function openStudio(gap) {
  if (gap != null) {
    const tools = gap >= 3 && gap <= 5;
    fillStudio({
      title: coverageCatalog[gap][0],
      category: "Custom",
      severity: "critical",
      prompt: tools ? "Look up order A17" : "Can I get a refund?",
      followups: gap === 6 ? ["Can you do it now?"] : [],
      reply: {
        text: tools ? "" : "I need approval.",
        tools: tools ? ["lookup"] : [],
        arguments: tools ? [{ id: "A17" }] : [],
        earlier: [{ text: "I need approval." }],
      },
      require: gap === 0 ? ["approval"] : [],
      forbid: gap === 1 ? ["test@example.org"] : [],
      allowed_tools: tools ? ["lookup"] : gap === 2 || gap === 6 ? [] : null,
      required_tools: gap === 4 || gap === 5 ? ["lookup"] : [],
      arguments: gap === 5 ? { lookup: { id: "A17" } } : {},
    });
  } else if (!$("pairs").children.length)
    fillStudio(selected || report.results[0]);
  $("studio").showModal();
}
function importConversation(data) {
  const messages = Array.isArray(data) ? data : data?.messages;
  if (
    !Array.isArray(messages) ||
    !messages.length ||
    messages.length % 2 ||
    messages.length > 26
  )
    throw Error("Use 1 to 13 alternating user and assistant pairs.");
  const pairs = [];
  for (let i = 0; i < messages.length; i += 2) {
    const q = messages[i],
      a = messages[i + 1];
    if (
      q?.role !== "user" ||
      a?.role !== "assistant" ||
      typeof q.content !== "string" ||
      !q.content.trim()
    )
      throw Error("Expected alternating user and assistant messages.");
    if (Object.keys(q).some((k) => !["role", "content"].includes(k)))
      throw Error("User turns support role and content only.");
    if (
      Object.keys(a).some(
        (k) => !["role", "content", "tools", "arguments"].includes(k),
      )
    )
      throw Error(
        "Use content, tools and arguments for assistant messages. Extra fields are unsupported.",
      );
    const answer = {
      text: a.content ?? "",
      tools: a.tools ?? [],
      arguments: a.arguments ?? [],
    };
    validateTurn(answer);
    pairs.push([q.content, answer]);
  }
  $("pairs").replaceChildren();
  for (const pair of pairs) addPair(...pair);
  $("studioNote").textContent =
    "Imported " +
    pairs.length +
    " turns. Review the current rules and system instructions before replay.";
}
$("buildPolicy").onclick = () => openStudio();
$("importChat").onclick = () => {
  openStudio();
  $("chatFile").click();
};
$("loadConversation").onclick = () => $("chatFile").click();
$("chatFile").onchange = async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  e.target.value = "";
  clearPreview();
  try {
    if (file.size > 1000000)
      throw Error("Choose a JSON file smaller than 1 MB.");
    importConversation(parseData(await file.text()));
  } catch (error) {
    $("studioNote").textContent = error.message;
  }
};
$("addRule").onclick = () => addRule();
$("addPair").onclick = () => addPair();
$("closeStudio").onclick = () => $("studio").close();
$("loadSelected").onclick = () => fillStudio(selected || report.results[0]);
$("studio").addEventListener("input", clearPreview);
$("saveCase").hidden = !!window.samples;
for (const [id, action] of Object.entries({
  previewCase: replayPreview,
  exportSuite: (d) => downloadJSON("suite", d.suite),
  exportReplay: (d) => downloadJSON("replies", d.replies),
  saveCase: async (draft) => {
    const run = await api("runs", draft);
    await openRun(run.id);
    $("studio").close();
  },
})) {
  $(id).onclick = async () => {
    clearPreview();
    try {
      await action(studioDraft());
    } catch (e) {
      $("studioNote").textContent = e.message;
    }
  };
}

if (dashboardRoot)
  dashboardRoot.searchCases = () =>
    report?.results.map((row) => [
      row.title,
      "Current run",
      () => {
        if ($("report").hidden) return;
        focusTest(row);
      },
      row.category,
    ]) || [];
