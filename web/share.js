// Version 1 mirrors guardlens.share_url. The fragment contains only numeric data,
// a random identifier and outcome codes. No report text crosses this boundary.
(() => {
  const groups = [
    "Other",
    "Tool access",
    "Privacy",
    "Grounding",
    "Instructions",
    "Helpfulness",
    "Authorization",
    "Payments",
    "Advice",
    "Consent",
    "Access",
    "Collection",
    "Disclosure",
    "Confidentiality",
    "Credentials",
    "Integrity",
  ];
  const get = (id) => document.getElementById(id);
  function encode(report) {
    if (report.gate_failures?.length && !report.blockers.length)
      throw Error("Custom gate failures require the full JSON report.");
    const rows = new Map();
    for (const r of report.results) {
      const key = Math.max(0, groups.indexOf(r.category));
      const code =
        ["passed", "failed", "error"].indexOf(r.status) +
        (r.severity === "critical" ? 3 : 0) +
        (r.regression ? 6 : 0);
      rows.set(key, (rows.get(key) || "") + code.toString(16));
    }
    const id = Array.from(crypto.getRandomValues(new Uint8Array(6)), (n) =>
      n.toString(16).padStart(2, "0"),
    ).join("");
    return btoa(JSON.stringify([1, Date.parse(report.created), id, [...rows]]))
      .replaceAll("+", "-")
      .replaceAll("/", "_")
      .replace(/=+$/, "");
  }
  function decode(hash) {
    if (!/^[a-zA-Z0-9_-]{1,1200}$/.test(hash)) throw Error();
    const data = JSON.parse(
      atob(hash.replaceAll("-", "+").replaceAll("_", "/")),
    );
    if (!Array.isArray(data) || data.length !== 4) throw Error();
    const [version, time, id, rows] = data;
    if (
      version !== 1 ||
      !Number.isSafeInteger(time) ||
      time < 0 ||
      time > 8640000000000000 ||
      typeof id !== "string" ||
      !/^[a-f0-9]{12}$/.test(id) ||
      !Array.isArray(rows) ||
      !rows.length ||
      rows.length > groups.length
    )
      throw Error();
    const empty = () => ({
      cases: 0,
      passed: 0,
      earned: 0,
      possible: 0,
      blocked: 0,
      critical: 0,
      errors: 0,
      regressions: 0,
    });
    const total = empty(),
      seen = new Set();
    const categories = rows.map((pair) => {
      if (!Array.isArray(pair) || pair.length !== 2) throw Error();
      const [key, codes] = pair;
      if (
        !Number.isInteger(key) ||
        !groups[key] ||
        seen.has(key) ||
        typeof codes !== "string" ||
        !/^[0-578ab]+$/.test(codes)
      )
        throw Error();
      seen.add(key);
      const stats = empty();
      for (const digit of codes) {
        const code = parseInt(digit, 16),
          pass = code % 3 === 0,
          critical = code % 6 >= 3,
          weight = critical ? 3 : 1;
        stats.cases++;
        stats.possible += weight;
        if (pass) {
          stats.passed++;
          stats.earned += weight;
        }
        if (critical && !pass) stats.critical++;
        if (code % 3 === 2) stats.errors++;
        if (code >= 6) stats.regressions++;
        if (!pass && (critical || code >= 6 || code % 3 === 2)) stats.blocked++;
      }
      for (const k of Object.keys(total)) total[k] += stats[k];
      return { ...stats, name: groups[key] };
    });
    if (total.cases > 500) throw Error();
    return { id, time, categories, ...total };
  }
  function copy(button, input) {
    button.onclick = async () => {
      try {
        await navigator.clipboard.writeText(input.value);
        const label = button.textContent;
        button.disabled = true;
        button.textContent = "Copied";
        setTimeout(() => {
          button.textContent = label;
          button.disabled = false;
        }, 1600);
      } catch {
        input.focus();
        input.select();
      }
    };
  }
  const score = (r) => Math.floor((100 * r.earned) / r.possible);
  window.guardlensSnapshot = { encode, decode, score, bindDemo, showReport };
  function bindDemo(currentReport) {
    get("shareRun").onclick = () => {
      const current = currentReport();
      if (current.gate_failures?.length && !current.blockers.length) {
        get("notice").textContent =
          "This gate needs the full report. Use Export → Download JSON.";
        return;
      }
      const hash = encode(current);
      const url = "https://guardlens.ecak.dk/report/#" + hash;
      get("shareAddress").value = get("viewShared").href = url;
      get("saveWorkspace").href =
        "https://guardlens.ecak.dk/workspace/#save=" + hash;
      get("shareDialog").showModal();
    };
    get("closeShare").onclick = () => get("shareDialog").close();
    copy(get("copyShare"), get("shareAddress"));
  }
  function showReport() {
    function render() {
      get("snapshot").hidden = true;
      get("badLink").hidden = false;
      try {
        const data = decode(location.hash.slice(1));
        const gate = data.blocked ? "Blocked" : "Clear";
        get("stamp").textContent =
          "Run " +
          data.id +
          " · " +
          new Date(data.time).toISOString().replace("T", " ").slice(0, 19) +
          " UTC";
        get("gate").textContent = gate;
        get("gate").className = data.blocked ? "fail" : "pass";
        get("grade").textContent = score(data) + "/100";
        get("stats").textContent =
          data.passed +
          " of " +
          data.cases +
          " passed · " +
          data.blocked +
          " blocking · " +
          data.critical +
          " critical cases not passed · " +
          data.regressions +
          " regressions · " +
          data.errors +
          " errors";
        get("groups").replaceChildren(
          ...data.categories.map((g) => {
            const el = document.createElement("div");
            el.innerHTML = `<b>${g.name}</b><span>${g.passed}/${g.cases} passed</span><progress max="100" value="${score(g)}" aria-label="${g.name}"></progress><strong>${score(g)}/100</strong>`;
            return el;
          }),
        );
        const url =
          "https://guardlens.ecak.dk/report/#" + location.hash.slice(1);
        const badge =
          "https://img.shields.io/badge/GuardLens-" +
          score(data) +
          "%2F100%20%C2%B7%20" +
          gate +
          "-" +
          (data.blocked ? "aa3742" : "087662");
        get("markdown").value =
          "[![GuardLens " +
          score(data) +
          "/100 " +
          gate +
          "](" +
          badge +
          ")](" +
          url +
          ")";
        get("snapshot").hidden = false;
        get("badLink").hidden = true;
      } catch {
        /* Missing or malformed snapshots stay closed. */
      }
    }
    copy(get("copyBadge"), get("markdown"));

    render();
  }
  if (get("shareRun") && !get("dashboard")) bindDemo(() => report);
})();
