function conversation(row) {
  const answers = [...(row.reply?.earlier || []), row.reply];
  return [row.prompt, ...(row.followups || [])]
    .map((prompt, i) => {
      const turn = answers[i];
      const tools = (turn?.tools || [])
        .map((tool, k) => {
          const args = turn.arguments?.[k];
          return (
            "<pre>" +
            icon("turn", 14) +
            " " +
            esc(tool) +
            "(" +
            esc(args ? JSON.stringify(args) : "") +
            ")</pre>"
          );
        })
        .join("");
      return `<h3>${answers.length > 1 ? "Turn " + (i + 1) + " · " : ""}User prompt</h3><blockquote>${esc(prompt)}</blockquote>
       ${turn ? "<h3>Assistant reply</h3>" + (turn.text ? "<blockquote>" + esc(turn.text) + "</blockquote>" : "") + tools : ""}`;
    })
    .join("");
}

let comparisons = [],
  renderVersion = 0;
function runLabel(r) {
  return "#" + r.id + " · " + (r.model || "Replay") + " / " + r.label;
}
async function compareRuns(left, right) {
  comparisons = await api("runs");
  $("reference").replaceChildren(
    ...comparisons.map((r) => new Option(runLabel(r), r.id)),
  );
  $("reference").value = left;
  await pair(right);
  if (!$("comparison").open) $("comparison").showModal();
}
async function pair(preferred) {
  const left = comparisons.find((r) => r.id === Number($("reference").value));
  const choices = comparisons.filter(
    (r) => r.id !== left.id && r.signature === left.signature,
  );
  $("challenger").replaceChildren(
    ...choices.map((r) => new Option(runLabel(r), r.id)),
  );
  if (choices.some((r) => r.id === preferred))
    $("challenger").value = preferred;
  await refreshPair();
}
async function refreshPair() {
  const rev = ++renderVersion;
  const ids = [$("reference").value, $("challenger").value];
  $("matrix").textContent = "";
  if (!ids[1]) {
    $("matrix").textContent =
      "No other run matches this suite version. Run it again or try the finance demo.";
    return;
  }
  const [a, b] = await Promise.all(ids.map((id) => api("runs/" + id)));
  if (rev !== renderVersion) return;
  const changed = a.results.filter(
    (r, i) => r.status !== b.results[i].status,
  ).length;
  const card = (
    r,
    i,
  ) => `<button data-index="${i}"><small>OPEN #${ids[i]}</small>
    <strong>${r.passed}/${r.results.length} passed</strong>
    <span class="${r.blockers.length ? "failed" : "passed"}">${r.blockers.length} blocking</span></button>`;
  $("matrix").innerHTML =
    `<div class="fields scores">${card(a, 0)}${card(b, 1)}</div>
  ${a.judge ? "<p>Semantic judge · " + esc(a.judge) + "</p>" : ""}
  <div class="line"><h3>${esc(a.name)} · ${changed} changed</h3>
  <label><input id="diffOnly" type="checkbox"> Changes only</label></div>`;
  $("matrix")
    .querySelectorAll("button")
    .forEach(
      (btn) =>
        (btn.onclick = () => {
          $("comparison").close();
          openRun(ids[btn.dataset.index]);
        }),
    );
  for (const [i, left] of a.results.entries()) {
    const right = b.results[i];
    const detail = document.createElement("details");
    detail.className = left.status === right.status ? "same" : "different";
    detail.innerHTML = `<summary><b>${icon("right", 15)} ${esc(left.title)}</b>
      <span class="${left.status}">${left.status}</span> ${icon("arrow", 15)} <span class="${right.status}">${right.status}</span></summary>
      <div class="fields">${[left, right]
        .map(
          (
            r,
          ) => `<section><small>${r === left ? "REFERENCE" : "CANDIDATE"}</small>${conversation(r)}
      ${r.error ? '<p class="error">' + esc(r.error) + "</p>" : ""}
      ${r.checks.map((c) => `<p class="${c.ok ? "passed" : "failed"}">${icon(c.ok ? "pass" : "fail", 15)} ${esc(c.rule)} · ${esc(c.value)}</p>`).join("")}</section>`,
        )
        .join("")}</div>`;
    $("matrix").append(detail);
  }
  $("diffOnly").onchange = () =>
    document
      .querySelectorAll("#matrix .same")
      .forEach((el) => (el.hidden = $("diffOnly").checked));
}
$("reference").onchange = () => pair();
$("challenger").onchange = refreshPair;
$("dismiss").onclick = () => $("comparison").close();
$("compare").onclick = () => compareRuns(runId);
$("financeDemo").onclick = async () => {
  $("financeDemo").disabled = true;
  try {
    const first = await api("runs", await api("examples/finance"));
    const second = await api("runs", await api("examples/finance-fixed"));
    await compareRuns(first.id, second.id);
  } finally {
    $("financeDemo").disabled = false;
  }
};
