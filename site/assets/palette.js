(() => {
  const dialog = $("palette"),
    input = $("lookup"),
    results = $("hits");
  let index, loading;
  function draw() {
    const pages = [
      ["Dashboard", "Page", "/demo/"],
      ["Playground", "Page", "/playground/"],
      ["Policy library", "Page", "/library/"],
      ["Workspace", "Page", "/workspace/"],
      ["Documentation", "Page", "/docs/"],
      ["Home", "Page", "/"],
    ];
    const commands = [];
    for (const id of [
      "firstSteps",
      "buildPolicy",
      "importChat",
      "coverage",
      "release",
      "changes",
      "compare",
      "history",
      "connectAgent",
    ]) {
      const button = $(id);
      if (button && !button.closest("[hidden]")) {
        const label =
          button.querySelector("span")?.textContent || button.textContent;
        commands.push([label, "Dashboard", () => button.click()]);
      }
    }
    if ($("dashboard")?.searchCases && !$("report").hidden)
      commands.push(...$("dashboard").searchCases());
    if (
      $("projects") &&
      !$("projects").closest("[hidden]") &&
      !$("projects").disabled
    ) {
      for (const option of $("projects").options)
        commands.push([
          option.text,
          "Project",
          () => {
            $("projects").value = option.value;
            $("projects").onchange();
          },
        ]);
    }
    const query = input.value.toLowerCase().trim();
    const words = query.split(/\s+/);
    const hits = [...commands, ...pages, ...(index || [])]
      .filter(([title, group, , body]) => {
        const haystack = [title, group, body].join(" ").toLowerCase();
        return words.every((w) => haystack.includes(w));
      })
      .sort(
        (a, b) =>
          Number(b[0].toLowerCase().includes(query)) -
          Number(a[0].toLowerCase().includes(query)),
      );
    results.replaceChildren();
    for (const [name, group, destination] of hits.slice(0, 40)) {
      const command = typeof destination === "function";
      const item = document.createElement(command ? "button" : "a");
      if (!command) item.href = destination;
      item.append(node("span", name), node("small", group));
      item.onclick = () => {
        dialog.close();
        if (command) destination();
      };
      results.append(item);
    }
    results.scrollTop = 0;
    $("hitCount").textContent = !index
      ? loading
        ? "Loading documentation…"
        : "Documentation unavailable. Try again."
      : !hits.length
        ? "No matches. Try a case name or a policy."
        : (hits.length > 40 ? "First 40 of " + hits.length : hits.length) +
          " results · ↑ ↓ to move · Enter to open";
  }
  function open() {
    if (document.querySelector("dialog[open]")) return;
    if (menu.getAttribute("aria-expanded") === "true") toggleMenu(false);
    input.value = "";
    if (!index && !loading) {
      loading = fetch("/search.txt")
        .then((r) => {
          if (!r.ok) throw Error();
          return r.json();
        })
        .then((data) => {
          index = data;
        })
        .catch(() => {})
        .finally(() => {
          loading = null;
          if (dialog.open) draw();
        });
    }
    draw();
    dialog.showModal();
    input.focus();
  }
  $("openSearch").onclick = open;
  $("closeSearch").onclick = () => dialog.close();
  dialog.onclose = () => {
    results.replaceChildren();
    input.value = "";
  };
  input.oninput = draw;
  dialog.onkeydown = (event) => {
    if (event.key === "Enter" && event.target === input) {
      event.preventDefault();
      results.firstElementChild?.click();
    }
    if (!["ArrowDown", "ArrowUp"].includes(event.key)) return;
    event.preventDefault();
    const items = [input, ...results.children],
      i = items.indexOf(document.activeElement);
    items[
      (i + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length
    ].focus();
  };
  document.addEventListener("keydown", (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      if (dialog.open) dialog.close();
      else open();
    }
  });
  window.addEventListener("popstate", () => {
    if (dialog.open) dialog.close();
  });
})();
