// Run after python build_demo.py with jsdom 26 and Node 22+.
const { JSDOM } = require("jsdom"),
  fs = require("fs"),
  vm = require("vm"),
  assert = require("node:assert");
async function run(signed) {
  const dom = new JSDOM(fs.readFileSync("dist/workspace/index.html", "utf8"), {
    url: "https://guardlens.ecak.dk/workspace/",
    runScripts: "outside-only",
  });
  const w = dom.window,
    d = w.document,
    get = (id) => d.getElementById(id);
  Object.assign(w, {
    Headers,
    Request,
    Response,
    fetch,
    TextEncoder,
    TextDecoder,
    AbortController,
    structuredClone,
    confirm: () => true,
  });
  Object.defineProperty(w.crypto, "subtle", { value: crypto.subtle });
  let projects = [],
    results = [],
    key = null;
  let automation,
    role = "owner";
  const ops = [];
  w.fetch = async (url) => {
    assert(url.startsWith("https://api.github.com/repos/example/demo"));
    if (url.endsWith(".yml")) return { status: 404 };
    return {
      ok: true,
      json: async () => ({
        private: false,
        full_name: "example/demo",
        default_branch: "main",
      }),
    };
  };
  const mock = {
    rpc: async (fn, { op, args }) => {
      assert.equal(fn, "workspace_action");
      ops.push({ op, args });
      if (op === "link")
        automation = { ...args, weekday: args.day, utc_hour: args.hour };
      return {
        data: {
          role,
          self: "me",
          members: [{ name: "me", role, id: "me" }],
          automation,
        },
      };
    },
    auth: {
      getSession: async () => ({ data: { session: {} } }),
      getUser: async () => ({ data: { user: {} } }),
    },
    from: (table) => {
      const q = {
        select: () => q,
        order: () => ({ data: projects, limit: () => ({ data: results }) }),
        eq: () => q,
        single: () => ({ data: projects[0] }),
        insert: (v) => {
          if (table === "projects") projects.push({ ...v, id: "test" });
          else results.push({ ...v, id: "run" });
          return q;
        },
        update: (v) => {
          key = v.upload_hash;
          return q;
        },
      };
      return q;
    },
  };
  for (const script of d.scripts)
    if (script.src) {
      const path = script.getAttribute("src");
      if (signed && path.endsWith("workspace.js"))
        w.supabase = { createClient: () => mock };
      await vm.runInContext(
        fs.readFileSync("dist" + path, "utf8"),
        dom.getInternalVMContext(),
      );
    }
  assert(!get("signin").disabled);
  assert.equal(
    get("deskStatus").textContent.includes("Could not"),
    false,
    get("deskStatus").textContent,
  );
  if (signed) {
    get("projectName").value = "test";
    await get("newProject").onsubmit({ preventDefault() {} });
    get("sampleRun").click();
    await get("confirmRun").onclick();
    assert.equal(results.length, 1);
    assert.equal(get("runsList").children.length, 1);
    assert(get("runsList").textContent.includes("Blocked"));
    get("sampleRun").click();
    await get("confirmRun").onclick();
    assert(get("comparisonRows").textContent.includes("Security score"));
    get("compareMode").value = "local";
    get("compareMode").onchange();
    const pair = w.samples.saas.variants;
    for (const [id, doc] of [
      ["baseFile", pair[1]],
      ["nextFile", pair[0]],
    ]) {
      Object.defineProperty(get(id), "files", {
        value: [{ size: 1024, text: async () => JSON.stringify(doc) }],
      });
    }
    await get("nextFile").onchange();
    assert(
      get("compareNote").textContent.includes("1 regression"),
      get("compareNote").textContent,
    );
    assert(get("comparisonRows").textContent.includes("Admin access"));
    get("content").dispatchEvent(new w.Event("leave"));
    assert(!get("comparisonRows").textContent);
    await get("makeKey").onclick();
    assert.equal(key?.length, 64);
    assert.equal(get("keyValue").value.length, 67);
    await get("revokeKey").onclick();
    assert.equal(key, null);
    await get("makeInvite").onclick();
    assert(get("inviteUrl").value.includes("#join=gli_"));
    get("keyLabel").value = "integration";
    await get("createRead").onclick();
    assert.match(get("readValue").value, /^glr_[0-9a-f]{64}$/);
    assert(!JSON.stringify(ops).includes(get("readValue").value));
    get("repo").value = "example/demo";
    get("cadence").value = "weekly";
    await get("saveRepo").onclick();
    assert(
      get("workflowCode").value.includes("17 5 * * 1"),
      get("teamStatus").textContent,
    );
    assert(
      get("installLink").href.includes("github.com/example/demo/new/main"),
    );
    assert(!get("readValue").value);
    role = "viewer";
    await get("refreshRuns").onclick();
    for (const id of [
      "auditBox",
      "publishBox",
      "apiPanel",
      "inviteTools",
      "saveControls",
      "deleteSettings",
      "publishTools",
    ])
      assert(get(id).hidden, id);
    console.log("Mock project, history, key rotation OK");
  } else console.log("Supabase SDK, sign-in screen OK");
  dom.window.close();
}
run(false)
  .then(() => run(true))
  .catch((e) => {
    console.error(e.message, e.stack.slice(-360));
    process.exit(1);
  });
