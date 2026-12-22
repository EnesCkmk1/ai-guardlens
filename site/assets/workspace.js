window.startWorkspace = async (root) => {
  const el = (id) => root.querySelector("#" + id);
  const { encode, decode, score } = window.guardlensSnapshot;
  const packed = (data) =>
    btoa(JSON.stringify(data))
      .replaceAll("+", "-")
      .replaceAll("/", "_")
      .replace(/=+$/, "");
  const unpack = (hash) => {
    decode(hash);
    return JSON.parse(atob(hash.replaceAll("-", "+").replaceAll("_", "/")));
  };
  const client = supabase.createClient(
    "https://jdmumquqtsbwmczmagrh.supabase.co",
    "sb_publishable_mQJzx5lVF06Op4i5Zuitiw_E0yhV-QC",
    {
      auth: {
        flowType: "pkce",
        storage: sessionStorage,
        detectSessionInUrl: false,
      },
    },
  );
  const selected = () => el("projects").value;
  const status = (msg) => (el("deskStatus").textContent = msg);
  const date = (t) =>
    new Date(t).toLocaleString("en-GB", {
      dateStyle: "medium",
      timeStyle: "short",
    });
  const node = (tag, text, cls = "") => {
    const n = document.createElement(tag);
    n.textContent = text;
    n.className = cls;
    return n;
  };
  const wipeKey = () => {
    el("keyPanel").hidden = true;
    el("keyValue").value = "";
  };
  const check = ({ data, error }) => {
    if (error) {
      if (error.code === "23505")
        throw Error("That name or result is already saved.");
      throw Error(
        "The workspace request failed. Check your connection or sign in again.",
      );
    }
    return data;
  };
  let busy = false;
  function action(fn) {
    return async (event) => {
      event?.preventDefault();
      if (busy) return;
      busy = true;
      status("");
      const controls = [
        ...root.querySelectorAll(".desk button,.desk input,.desk select"),
      ].filter((n) => !n.disabled);
      controls.forEach((n) => (n.disabled = true));
      try {
        await fn(event);
      } catch (e) {
        status(e.message || "Try again.");
      } finally {
        controls.forEach((n) => (n.disabled = false));
        busy = false;
      }
    };
  }
  function preview(hash, source) {
    const stats = decode(hash);
    sessionStorage.setItem("pending-run", JSON.stringify({ hash, source }));
    el("preview").textContent =
      source +
      " · " +
      date(stats.time) +
      " · " +
      score(stats) +
      "/100 · " +
      stats.cases +
      " cases · " +
      stats.blocked +
      " blocking. Only test outcomes and fixed categories will be saved to " +
      el("projects").selectedOptions[0].text +
      ".";
    el("pending").hidden = false;
  }
  function cancel() {
    sessionStorage.removeItem("pending-run");
    el("pending").hidden = true;
  }
  async function loadRuns() {
    wipeKey();
    const id = selected();
    el("runsList").replaceChildren();
    el("timeline").replaceChildren();
    el("historyNote").textContent = "Loading…";
    const pending = sessionStorage.getItem("pending-run");
    if (pending) {
      const { hash, source } = JSON.parse(pending);
      preview(hash, source);
    }
    const rows = check(
      await client
        .from("evaluations")
        .select("id,saved_at,snapshot,source")
        .eq("project_id", id)
        .order("saved_at", { ascending: false })
        .limit(100),
    );
    if (id !== selected()) return;
    el("historyNote").textContent = rows.length
      ? "Latest " +
        rows.length +
        " saved runs. Open a date for the full summary. Red bars indicate blocked runs."
      : "No results yet. Import a GuardLens JSON report or save a sample to explore the history.";
    for (const row of rows) {
      const hash = packed(row.snapshot);
      const stats = decode(hash);
      const label = date(stats.time);
      const gate = stats.blocked ? "Blocked" : "Clear";
      const link = node("a", label);
      link.href = "/report/#" + hash;
      const line = node("div", "", "resultRow");
      const remove = node("button", "Remove");
      remove.onclick = action(async () => {
        if (
          !confirm(
            "Remove this saved run? Previously shared links will still work.",
          )
        )
          return;
        check(
          await client
            .from("evaluations")
            .delete()
            .eq("id", row.id)
            .eq("project_id", id),
        );
        await loadRuns();
      });
      line.append(
        link,
        node("small", row.source),
        node("strong", score(stats) + "/100"),
        node("span", stats.passed + "/" + stats.cases + " passed"),
        node("b", gate, stats.blocked ? "bad" : "good"),
        remove,
      );
      el("runsList").append(line);
      const bar = node("a", "", stats.blocked ? "bad" : "good");
      bar.title = label + " · " + score(stats) + "/100 · " + gate;
      bar.href = link.href;
      bar.setAttribute("aria-label", bar.title);
      bar.style.height = 5 + score(stats) + "px";
      el("timeline").prepend(bar);
    }
  }
  async function loadProjects(prefer) {
    wipeKey();
    const projects = check(
      await client
        .from("projects")
        .select("id,name,created_at")
        .order("created_at", { ascending: false }),
    );
    el("projects").replaceChildren(
      ...projects.map((p) => new Option(p.name, p.id)),
    );
    if (prefer) el("projects").value = prefer;
    el("newProject").hidden = !!projects.length;
    el("projectPanel").hidden = !projects.length;
    if (projects.length) await loadRuns();
    else status("Create your first project to save results.");
  }
  el("newToggle").onclick = () => {
    el("newProject").hidden = !el("newProject").hidden;
    el("projectName").focus();
  };
  el("newProject").onsubmit = action(async () => {
    const name = el("projectName").value.trim();
    if (!name) return status("Enter a project name.");
    const created = check(
      await client.from("projects").insert({ name }).select("id").single(),
    );
    el("projectName").value = "";
    await loadProjects(created.id);
  });
  el("projects").onchange = el("refreshRuns").onclick = action(loadRuns);
  el("deleteProject").onclick = action(async () => {
    if (
      !confirm(
        "Delete " +
          el("projects").selectedOptions[0].text +
          " and all saved results? This cannot be undone.",
      )
    )
      return;
    check(await client.from("projects").delete().eq("id", selected()));
    cancel();
    await loadProjects();
  });
  el("cancelRun").onclick = cancel;
  el("sampleRun").onclick = () =>
    preview(
      encode({
        ...window.samples.candidate.variants[0],
        created: new Date().toISOString(),
      }),
      "Sample",
    );
  el("importRun").onclick = () => el("reportFile").click();
  el("reportFile").onchange = action(async () => {
    const file = el("reportFile").files[0];
    el("reportFile").value = "";
    if (!file) return;
    try {
      if (file.size > 10000000) throw Error();
      const run = JSON.parse(await file.text());
      if (
        !Array.isArray(run.results) ||
        run.results.length > 500 ||
        run.results.some(
          (r) =>
            !["critical", "warning"].includes(r.severity) ||
            !["passed", "failed", "error"].includes(r.status) ||
            typeof r.regression !== "boolean",
        )
      )
        throw Error();
      if (run.gate_failures?.length && !run.blockers?.length) {
        cancel();
        status("This run was blocked by a custom gate. Numeric snapshots cannot retain that result.");
        return;
      }
      preview(encode(run), "Import");
    } catch {
      cancel();
      status(
        "Choose a GuardLens JSON report with up to 500 cases, under 10 MB.",
      );
    }
  });
  el("confirmRun").onclick = action(async () => {
    const { hash, source } = JSON.parse(sessionStorage.getItem("pending-run"));
    check(
      await client
        .from("evaluations")
        .insert({ project_id: selected(), snapshot: unpack(hash), source }),
    );
    cancel();
    await loadRuns();
    status("Saved to this project.");
  });
  const hex = (bytes) =>
    Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  async function setKey(upload_hash) {
    check(
      await client
        .from("projects")
        .update({ upload_hash })
        .eq("id", selected())
        .select("id")
        .single(),
    );
    wipeKey();
  }
  el("makeKey").onclick = action(async () => {
    if (
      !confirm(
        "Generate a new key? This will stop uploads using an earlier key for this project.",
      )
    )
      return;
    const key = "gl_" + hex(crypto.getRandomValues(new Uint8Array(32)));
    await setKey(
      hex(
        new Uint8Array(
          await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key)),
        ),
      ),
    );
    if (!root.isConnected) return;
    el("keyPanel").hidden = false;
    el("keyValue").value = key;
  });
  el("keyValue").onclick = () => el("keyValue").select();
  el("revokeKey").onclick = action(async () => {
    if (confirm("Revoke the current upload key?")) {
      await setKey(null);
      status("Key revoked.");
    }
  });
  window.addEventListener("pagehide", wipeKey);
  root.addEventListener("leave", wipeKey);
  el("signin").onclick = action(async () => {
    check(
      await client.auth.signInWithOAuth({
        provider: "github",
        options: { redirectTo: "https://guardlens.ecak.dk/workspace/" },
      }),
    );
  });
  el("signout").onclick = action(async () => {
    wipeKey();
    cancel();
    await client.auth.signOut({ scope: "local" });
    sessionStorage.removeItem("sb-jdmumquqtsbwmczmagrh-auth-token");
    location.replace("/workspace/");
  });
  const params = new URLSearchParams(location.search);
  const hash = location.hash;
  if (location.search || hash) history.replaceState(null, "", "/workspace/");
  try {
    if (hash.startsWith("#save=")) {
      unpack(hash.slice(6));
      sessionStorage.setItem(
        "pending-run",
        JSON.stringify({ hash: hash.slice(6), source: "Import" }),
      );
    }
    if (params.has("error") || hash.startsWith("#error")) throw Error();
    if (params.has("code"))
      check(await client.auth.exchangeCodeForSession(params.get("code")));
    const session = check(await client.auth.getSession()).session;
    if (!session) {
      status(
        sessionStorage.getItem("pending-run")
          ? "Sign in to choose where to save this result."
          : "",
      );
      return;
    }
    check(await client.auth.getUser());
    el("signPanel").hidden = true;
    el("privateDesk").hidden = false;
    status("");
    await loadProjects();
  } catch {
    status(
      "Could not load your workspace. Retry sign-in in this tab or check your connection.",
    );
  } finally {
    el("signin").disabled = false;
  }
};
