// Inputs are validated numeric fields and a fixed set of schedule options.
// No project key or repository-supplied code is embedded in the YAML.
function guardLensWorkflow({ cadence, weekday, utc_hour }) {
  if (
    !Number.isInteger(weekday) ||
    weekday < 0 ||
    weekday > 6 ||
    !Number.isInteger(utc_hour) ||
    utc_hour < 0 ||
    utc_hour > 23 ||
    !["daily", "weekly", "weekdays", "manual"].includes(cadence)
  )
    throw Error("Choose a valid schedule.");
  const day =
    cadence === "weekly" ? weekday : cadence === "weekdays" ? "1-5" : "*";
  const timing =
    cadence === "manual"
      ? ""
      : '\n  schedule:\n    - cron: "17 ' + utc_hour + " * * " + day + '"';
  return `name: GuardLens
on:
  pull_request:
  workflow_dispatch:${timing}
permissions:
  contents: read
jobs:
  replay:
    if: github.event.repository.private == false
    runs-on: ubuntu-latest
    outputs:
      metrics: \${{ steps.evaluate.outputs.metrics }}
    timeout-minutes: 5
    steps:
      - uses: actions/checkout@v4
        with:
          path: candidate
          persist-credentials: false
      - uses: actions/checkout@v4
        if: github.event_name == 'pull_request'
        with:
          ref: \${{ github.event.pull_request.base.sha }}
          path: reference
          persist-credentials: false
      - uses: actions/setup-python@v5
        with:
          python-version: "3.12"
      - run: python -I -m pip install git+https://github.com/EnesCkmk1/ai-guardlens.git@222c63ce610dca3c9fcba05db33c99b44a1cd64f
      - name: Evaluate recorded replies
        id: evaluate
        env:
          GUARDLENS_UPLOAD_TOKEN: \${{ github.event_name != 'pull_request' && github.ref_type == 'branch' && github.ref_name == github.event.repository.default_branch && secrets.GUARDLENS_UPLOAD_TOKEN || '' }}
        shell: bash
        run: |
          set -euo pipefail
          args=()
          if [[ -f reference/suite.json && -f reference/replies.json ]]; then
            guardlens reference/suite.json --replay reference/replies.json --out "$RUNNER_TEMP/base.json" || test "$?" = 1
            args+=(--baseline "$RUNNER_TEMP/base.json")
          elif [[ -f candidate/baseline.json ]]; then
            args+=(--baseline candidate/baseline.json)
          fi
          if [[ -n "$GUARDLENS_UPLOAD_TOKEN" ]]; then args+=(--sync); fi
          status=0
          guardlens candidate/suite.json --replay candidate/replies.json --summary "$GITHUB_STEP_SUMMARY" "\${args[@]}" --out "$RUNNER_TEMP/candidate.json" || status=$?
          if [[ "$status" -gt 1 ]]; then exit "$status"; fi
          python -I - <<'PY'
          import json, os
          with open(os.path.join(os.environ['RUNNER_TEMP'], 'candidate.json')) as f:
              report = json.load(f)
          metrics = dict(score=report['security']['score'], passed=report['passed'],
                         cases=len(report['results']), blocked=bool(report['blockers']),
                         compared=bool(report['baseline']),
                         regressions=sum(row['regression'] for row in report['results']))
          with open(os.environ['GITHUB_OUTPUT'], 'a') as f:
              print('metrics=' + json.dumps(metrics), file=f)
          PY
          exit "$status"
  comment:
    needs: replay
    if: >-
      always() && github.event_name == 'pull_request' &&
      github.event.repository.private == false &&
      github.event.pull_request.head.repo.full_name == github.repository &&
      github.actor != 'dependabot[bot]' && needs.replay.outputs.metrics != '' &&
      vars.GUARDLENS_PR_COMMENTS != 'false'
    runs-on: ubuntu-latest
    timeout-minutes: 2
    permissions:
      pull-requests: write
    steps:
      - uses: actions/github-script@v7
        continue-on-error: true
        env:
          METRICS: \${{ needs.replay.outputs.metrics }}
        with:
          script: |
            const {owner, repo} = context.repo
            const issue_number = context.issue.number
            const pr = await github.rest.pulls.get({owner, repo, pull_number: issue_number})
            if (pr.data.head.sha !== context.payload.pull_request.head.sha) return
            const m = JSON.parse(process.env.METRICS)
            const marker = '<!-- guardlens-replay -->'
            const change = m.compared ? m.regressions + ' regressions' : 'No baseline'
            const body = [marker, '### GuardLens · ' + (m.blocked ? 'Block release' : 'Checks clear'),
              m.score + '/100 · ' + m.passed + '/' + m.cases + ' passed · ' + change,
              '[View run](' + context.serverUrl + '/' + owner + '/' + repo + '/actions/runs/' + context.runId + ')'].join('\\n\\n')
            const comments = await github.paginate(github.rest.issues.listComments, {owner, repo, issue_number, per_page: 100})
            const old = comments.find(c => c.user.login === 'github-actions[bot]' && c.body?.startsWith(marker))
            if (old) await github.rest.issues.updateComment({owner, repo, comment_id: old.id, body})
            else await github.rest.issues.createComment({owner, repo, issue_number, body})
`;
}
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
    el("inviteUrl").value = el("readValue").value = "";
    el("inviteBox").hidden = el("readBox").hidden = true;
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
  const rpc = async (op, args = {}, pid = selected()) => {
    const { data, error } = await client.rpc("workspace_action", {
      pid,
      op,
      args,
    });
    if (error)
      throw Error(
        op === "join"
          ? "Invitation expired, already used or already a member."
          : "Could not update this project. Check your role and refresh.",
      );
    return data;
  };
  const secret = (prefix) =>
    prefix + hex(crypto.getRandomValues(new Uint8Array(32)));
  const digest = async (value) =>
    hex(
      new Uint8Array(
        await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)),
      ),
    );
  const toolStatus = (message) => (el("teamStatus").textContent = message);
  let access, settings;
  const toolAction = (fn) =>
    action(async () => {
      toolStatus("");
      try {
        await fn(selected());
      } catch (error) {
        toolStatus(error.message);
      }
    });
  const button = (label, fn) => {
    const b = node("button", label);
    b.onclick = toolAction(fn);
    return b;
  };
  const row = (...items) => {
    const div = node("div", "", "teamRow");
    div.append(...items);
    return div;
  };
  function reveal(box, input, value, pid) {
    if (!root.isConnected || pid !== selected()) return;
    el(box).hidden = false;
    el(input).value = value;
    el(input).select();
  }
  async function updateTeam(pid, op, args) {
    await rpc(op, args, pid);
    await loadRuns();
  }
  function showTools(info) {
    access = info.role;
    const owner = access === "owner",
      manager = owner || access === "admin";
    el("accessLabel").textContent = access;
    el("projectTools").hidden = false;
    el("apiPanel").hidden =
      el("deleteSettings").hidden =
      el("repoSettings").hidden =
      el("publishTools").hidden =
        !owner;
    el("inviteTools").hidden = !manager;
    el("leaveTeam").hidden = owner;
    el("saveControls").hidden = access === "viewer";
    const roles = owner ? ["viewer", "member", "admin"] : ["viewer", "member"];
    const options = () => roles.map((r) => new Option(r, r));
    el("inviteLevel").replaceChildren(...options());
    el("roster").replaceChildren(
      ...info.members.map((person) => {
        const label = node(
          "strong",
          person.name + (person.id === info.self ? " (you)" : ""),
        );
        if (!manager || !roles.includes(person.role))
          return row(label, node("span", person.role));
        const select = node("select");
        select.setAttribute("aria-label", "Role for " + person.name);
        select.replaceChildren(...options());
        select.value = person.role;
        select.onchange = toolAction(async (pid) => {
          const role = select.value;
          select.value = person.role;
          if (confirm("Change " + person.name + " to " + role + "?"))
            await updateTeam(pid, "role", { id: person.id, role });
        });
        return row(
          label,
          select,
          button("Remove", async (pid) => {
            if (confirm("Remove " + person.name + " from this project?"))
              await updateTeam(pid, "remove", { id: person.id });
          }),
        );
      }),
    );
    el("invites").replaceChildren(
      ...(info.invites || []).map((inv) =>
        row(
          node("span", inv.role + " link · expires " + date(inv.expires)),
          button("Cancel link", (pid) =>
            updateTeam(pid, "cancel", { id: inv.id }),
          ),
        ),
      ),
    );
    el("readKeys").replaceChildren(
      ...(info.keys || []).map((key) =>
        row(
          node(
            "span",
            key.label +
              " · " +
              key.calls +
              " calls · " +
              (key.last_used ? date(key.last_used) : "never used"),
          ),
          button("Revoke", async (pid) => {
            if (confirm("Revoke " + key.label + "?"))
              await updateTeam(pid, "revoke", { id: key.id });
          }),
        ),
      ),
    );
    el("quota").textContent =
      "Today (UTC) · " +
      (info.usage?.read || 0) +
      " reads · " +
      (info.usage?.upload || 0) +
      " uploads. Each direction allows 30 requests per minute and 500 per day across all keys.";
    settings = info.automation;
    el("automation").hidden = !owner && !settings;
    el("linked").hidden = !settings;
    el("repo").value = el("repoName").textContent = settings?.repo || "";
    el("cadence").value = settings?.cadence || "manual";
    el("hour").value = settings?.utc_hour ?? 5;
    el("day").value = settings?.weekday ?? 1;
    el("cadence").onchange();
    el("workflowCode").value = "";
    if (settings) {
      el("workflowState").textContent =
        "Saved plan · " +
        settings.cadence +
        ". Check GitHub to verify the active workflow.";
      const base = "https://github.com/" + settings.repo;
      el("actionsLink").href = base + "/actions";
      el("secretsLink").href = base + "/settings/secrets/actions";
      el("workflowCode").value = guardLensWorkflow(settings);
      el("installLink").hidden = true;
    }
  }
  el("makeInvite").onclick = toolAction(async (pid) => {
    const raw = secret("gli_"),
      role = el("inviteLevel").value;
    await updateTeam(pid, "invite", { role, digest: await digest(raw) });
    reveal(
      "inviteBox",
      "inviteUrl",
      "https://guardlens.ecak.dk/workspace/#join=" + raw,
      pid,
    );
  });
  el("createRead").onclick = toolAction(async (pid) => {
    const label = el("keyLabel").value.trim();
    if (!label) throw Error("Enter a key name.");
    const raw = secret("glr_");
    await updateTeam(pid, "key", { label, digest: await digest(raw) });
    el("keyLabel").value = "";
    reveal("readBox", "readValue", raw, pid);
  });
  for (const name of ["readValue", "inviteUrl"])
    el(name).onclick = () => el(name).select();
  el("leaveTeam").onclick = toolAction(async (pid) => {
    if (
      !confirm(
        "Leave this project? You will need another invitation to rejoin.",
      )
    )
      return;
    await rpc("leave", {}, pid);
    await loadProjects();
  });
  el("hour").replaceChildren(
    ...Array.from(
      { length: 24 },
      (_, i) => new Option(String(i).padStart(2, "0") + ":17", i),
    ),
  );
  el("day").replaceChildren(
    ...[
      "Sunday",
      "Monday",
      "Tuesday",
      "Wednesday",
      "Thursday",
      "Friday",
      "Saturday",
    ].map((d, i) => new Option(d, i)),
  );
  el("cadence").onchange = () => {
    el("dayLabel").hidden = el("cadence").value !== "weekly";
    el("hourLabel").hidden = el("cadence").value === "manual";
  };
  async function github(repo, suffix = "") {
    const response = await fetch(
      "https://api.github.com/repos/" + repo + suffix,
      { credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store" },
    );
    if (response.status === 404 && suffix) return null;
    if (!response.ok)
      throw Error(
        "GitHub could not verify the public repository. Check the name or try later.",
      );
    return response.json();
  }
  async function checkWorkflow(pid) {
    const repo = settings.repo;
    const meta = await github(repo);
    if (
      meta.private !== false ||
      meta.archived ||
      meta.full_name.toLowerCase() !== repo.toLowerCase()
    )
      throw Error("Use an active public repository.");
    const path = ".github/workflows/guardlens.yml";
    const existing = await github(repo, "/contents/" + path);
    if (selected() !== pid) return;
    const link = el("installLink");
    const branch = encodeURIComponent(meta.default_branch);
    const base = "https://github.com/" + repo;
    const yaml = el("workflowCode").value;
    link.hidden = false;
    if (!existing) {
      link.href =
        base +
        "/new/" +
        branch +
        "?" +
        new URLSearchParams({ filename: path, value: yaml });
      link.textContent = "Create workflow";
      el("workflowState").textContent =
        "Not installed. Commit the generated file on GitHub to start.";
      return;
    }
    link.textContent = "Edit workflow";
    link.href = base + "/edit/" + branch + "/" + path;
    const matches =
      existing.content && atob(existing.content).trim() === yaml.trim();
    el("workflowState").textContent = matches
      ? "Installed · checking runs…"
      : "Different workflow on GitHub. Copy YAML and review the changes in the editor.";
    const runs = await github(
      repo,
      "/actions/workflows/guardlens.yml/runs?per_page=1",
    );
    if (selected() !== pid) return;
    const latest = runs?.workflow_runs?.[0];
    el("actionsLink").href = base + "/actions/workflows/guardlens.yml";
    if (matches)
      el("workflowState").textContent =
        "Installed · " +
        settings.cadence +
        " · " +
        (latest
          ? (latest.conclusion || latest.status) +
            " · " +
            date(latest.created_at)
          : "no runs yet");
  }
  el("saveRepo").onclick = toolAction(async (pid) => {
    const repo = el("repo")
      .value.trim()
      .replace(/^https:\/\/github\.com\//, "")
      .replace(/\/$/, "");
    if (!/^[a-zA-Z0-9-]{1,39}\/[a-zA-Z0-9_-][a-zA-Z0-9_.-]{0,99}$/.test(repo))
      throw Error("Enter owner/repository.");
    if (settings && settings.repo.toLowerCase() !== repo.toLowerCase())
      throw Error(
        "Disconnect the previous repository first to revoke its upload key.",
      );
    const args = {
      repo,
      cadence: el("cadence").value,
      hour: Number(el("hour").value),
      day: Number(el("day").value),
    };
    const meta = await github(repo);
    if (
      meta.private !== false ||
      meta.archived ||
      meta.full_name.toLowerCase() !== repo.toLowerCase()
    )
      throw Error("Use an active public repository.");
    await updateTeam(pid, "link", args);
    await checkWorkflow(pid);
  });
  el("checkWorkflow").onclick = toolAction(checkWorkflow);
  el("copyYaml").onclick = toolAction(async () => {
    try {
      await navigator.clipboard.writeText(el("workflowCode").value);
      toolStatus("Workflow copied.");
    } catch {
      el("workflowCode").select();
      toolStatus("Copy the selected workflow.");
    }
  });
  el("disconnectRepo").onclick = toolAction(async (pid) => {
    if (
      confirm(
        "Disconnect and revoke the upload key? Remove the workflow separately on GitHub.",
      )
    )
      await updateTeam(pid, "unlink", {});
  });
  let publishedURL = "",
    historyRows = [],
    revision = 0;
  function showReview(info) {
    const owner = info.role === "owner";
    el("auditBox").hidden = !owner && info.role !== "admin";
    el("eventRows").replaceChildren();
    el("publishBox").hidden = !owner && !info.publication;
    el("publishForm").hidden = !owner || !!info.publication;
    el("publicLink").hidden = !info.publication;
    el("unpublishPage").hidden = !owner;
    el("publicTitle").value = "";
    el("visibility").textContent = info.publication?.title || "Private";
    publishedURL = info.publication
      ? "https://guardlens.ecak.dk/trust/#" + info.publication.handle
      : "";
    el("trustLink").href = publishedURL;
  }
  el("publishPage").onclick = toolAction(async (pid) => {
    const title = el("publicTitle").value.trim();
    if (!title) throw Error("Choose a public title.");
    if (
      confirm(
        "Publish recent and future results under “" +
          title +
          "” for anyone with the link?",
      )
    )
      await updateTeam(pid, "publish", { title });
  });
  el("unpublishPage").onclick = toolAction(async (pid) => {
    if (confirm("Disable this public link permanently?"))
      await updateTeam(pid, "unpublish", {});
  });
  for (const id of ["copyTrust", "copyBadge"])
    el(id).onclick = toolAction(async () => {
      await navigator.clipboard.writeText(
        id === "copyTrust"
          ? publishedURL
          : "[![GuardLens test history](https://guardlens.ecak.dk/assets/trust.svg)](" +
              publishedURL +
              ")",
      );
      toolStatus("Copied.");
    });
  el("loadEvents").onclick = toolAction(async (pid) => {
    const events = await rpc("activity", {}, pid);
    if (pid !== selected()) return;
    el("eventRows").replaceChildren(
      ...events.map((e) =>
        row(
          node("strong", e.actor),
          node(
            "span",
            [e.event, e.subject, e.role].filter(Boolean).join(" · "),
          ),
          node("small", date(e.time)),
        ),
      ),
    );
    if (!events.length)
      el("eventRows").textContent = "No recorded changes yet.";
  });
  el("auditBox").ontoggle = () => {
    if (el("auditBox").open && !busy) el("loadEvents").click();
  };
  function clearComparison() {
    revision++;
    for (const id of ["baseFile", "nextFile"]) el(id).value = "";
    el("comparisonRows").replaceChildren();
  }
  root.addEventListener("leave", clearComparison);
  window.addEventListener("pagehide", clearComparison);
  function compareRow(title, before, after, tone = "") {
    const div = node("div", "", "compareLine");
    div.append(
      node("strong", title),
      node("span", before),
      node("span", after, tone),
    );
    el("comparisonRows").append(div);
  }
  const tone = (before, after) =>
    before === after ? "" : after > before ? "good" : "bad";
  async function compare() {
    const seq = ++revision,
      local = el("compareMode").value === "local",
      note = el("compareNote");
    el("comparisonRows").replaceChildren();
    el("savedInputs").hidden = local;
    el("localInputs").hidden = !local;
    if (local) {
      note.textContent =
        "Choose two GuardLens reports from the same suite. Replies and checks stay in this tab.";
      const files = ["baseFile", "nextFile"].map((id) => el(id).files[0]);
      if (!files.every(Boolean)) return;
      try {
        const [a, b] = await Promise.all(
          files.map(async (file) => {
            if (file.size > 10000000) throw Error();
            const doc = JSON.parse(await file.text());
            if (
              !doc.signature ||
              !Array.isArray(doc.results) ||
              !doc.results.length ||
              doc.results.length > 500
            )
              throw Error();
            return doc;
          }),
        );
        if (seq !== revision) return;
        if (a.signature !== b.signature)
          return void (note.textContent =
            "These suite versions differ. Choose reports with matching signatures.");
        const prior = new Map(a.results.map((r) => [r.id, r]));
        if (
          prior.size !== b.results.length ||
          new Set(b.results.map((r) => r.id)).size !== prior.size
        )
          throw Error();
        const detail = (r) =>
          [
            r.status.toUpperCase(),
            r.error,
            ...(r.checks || [])
              .filter((c) => !c.ok)
              .map((c) => "Failed · " + c.rule + " " + c.value),
            ...(r.reply
              ? [...(r.reply.earlier || []), r.reply].map((turn) =>
                  [
                    turn.text,
                    ...(turn.tools || []).map(
                      (tool, i) =>
                        tool +
                        "(" +
                        JSON.stringify(turn.arguments?.[i] || {}) +
                        ")",
                    ),
                  ]
                    .filter(Boolean)
                    .join("\n"),
                )
              : []),
          ]
            .filter(Boolean)
            .join("\n");
        let changed = 0,
          regressed = 0;
        for (const r of b.results) {
          const old = prior.get(r.id),
            before = detail(old),
            after = detail(r);
          if (before === after) continue;
          changed++;
          const regression = old.status === "passed" && r.status !== "passed";
          if (regression) regressed++;
          compareRow(
            r.title || r.id,
            before,
            after,
            regression
              ? "bad"
              : old.status !== r.status && r.status === "passed"
                ? "good"
                : "",
          );
        }
        note.textContent =
          changed +
          (changed === 1 ? " changed case · " : " changed cases · ") +
          regressed +
          (regressed === 1 ? " regression · " : " regressions · ") +
          prior.size +
          " compared";
      } catch {
        if (seq === revision) {
          el("comparisonRows").replaceChildren();
          note.textContent =
            "Choose valid GuardLens reports with up to 500 cases and 10 MB each.";
        }
      }
      return;
    }
    const [a, b] = ["older", "newer"].map((id) => historyRows[el(id).value]);
    if (!a || !b || a === b)
      return void (note.textContent =
        "Choose two different runs or compare local files.");
    note.textContent =
      "Passed cases by category. Saved summaries cannot verify matching suites or identify individual tests.";
    compareRow(
      "Security score",
      score(a) + "/100",
      score(b) + "/100",
      tone(score(a), score(b)),
    );
    compareRow(
      "Blocking cases",
      a.blocked,
      b.blocked,
      tone(b.blocked, a.blocked),
    );
    const format = (c) => (c ? c.passed + " / " + c.cases : "—");
    for (const name of new Set(
      [...a.categories, ...b.categories].map((c) => c.name),
    )) {
      const [x, y] = [a, b].map((s) =>
        s.categories.find((c) => c.name === name),
      );
      compareRow(
        name,
        format(x),
        format(y),
        x && y ? tone(x.passed / x.cases, y.passed / y.cases) : "",
      );
    }
  }
  function showComparison(rows) {
    historyRows = rows.map((r) => decode(packed(r.snapshot)));
    for (const id of ["older", "newer"]) {
      el(id).replaceChildren(
        ...rows.map(
          (r, i) =>
            new Option(
              "#" +
                (rows.length - i) +
                " · " +
                date(r.saved_at) +
                " · " +
                r.source,
              i,
            ),
        ),
      );
    }
    if (rows.length > 1) el("older").value = "1";
    compare();
  }
  el("compareMode").onchange = () => {
    clearComparison();
    compare();
  };
  for (const id of ["older", "newer", "baseFile", "nextFile"])
    el(id).onchange = compare;
  async function loadRuns() {
    clearComparison();
    wipeKey();
    const id = selected();
    el("projectTools").hidden = el("saveControls").hidden = true;
    toolStatus("");
    if (!id) return;
    el("runsList").replaceChildren();
    el("timeline").replaceChildren();
    el("historyNote").textContent = "Loading…";
    const info = await rpc("info", {}, id);
    if (id !== selected()) return;
    showTools(info);
    showReview(info);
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
    showComparison(rows);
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
      remove.hidden = !["admin", "owner"].includes(access);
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
        status(
          "This run was blocked by a custom gate. Numeric snapshots cannot retain that result.",
        );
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
    if (/^#join=gli_[0-9a-f]{64}$/.test(hash))
      sessionStorage.setItem("team-invite", hash.slice(6));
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
        sessionStorage.getItem("team-invite")
          ? "Sign in to accept your project invitation."
          : sessionStorage.getItem("pending-run")
            ? "Sign in to choose where to save this result."
            : "",
      );
      return;
    }
    check(await client.auth.getUser());
    el("signPanel").hidden = true;
    el("privateDesk").hidden = false;
    el("joinBox").hidden = !sessionStorage.getItem("team-invite");
    el("declineInvite").onclick = () => {
      sessionStorage.removeItem("team-invite");
      el("joinBox").hidden = true;
    };
    el("acceptInvite").onclick = action(async () => {
      const pid = await rpc(
        "join",
        { token: sessionStorage.getItem("team-invite") },
        null,
      );
      sessionStorage.removeItem("team-invite");
      el("joinBox").hidden = true;
      await loadProjects(pid);
    });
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
