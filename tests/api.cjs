// Run after python build_demo.py with jsdom 26 and Node 22+.
const { JSDOM } = require("jsdom"),
  fs = require("fs"),
  vm = require("vm"),
  assert = require("node:assert");
(async () => {
  const dom = new JSDOM(fs.readFileSync("dist/docs/api/index.html", "utf8"), {
    url: "https://guardlens.ecak.dk/docs/api/",
    runScripts: "outside-only",
  });
  const w = dom.window,
    d = w.document;
  let calls = 0;
  Object.assign(w, {
    Headers,
    Request,
    Response,
    TextEncoder,
    TextDecoder,
    AbortController,
    structuredClone,
    fetch: async (url, opt) => {
      assert(url.endsWith("/rpc/history_v1"));
      assert.equal(opt.method, "POST");
      assert.equal(JSON.parse(opt.body).amount, 5);
      calls++;
      return { ok: true, json: async () => [{ id: "test" }] };
    },
  });
  for (const script of d.scripts)
    if (script.src)
      await vm.runInContext(
        fs.readFileSync("dist" + script.getAttribute("src"), "utf8"),
        dom.getInternalVMContext(),
      );
  const key = d.querySelector("#apiExample input"),
    run = d.querySelector("#apiExample button"),
    result = d.querySelector("#apiExample pre");
  key.value = "gl_" + "0".repeat(64);
  await run.onclick();
  assert.equal(calls, 0);
  for (let i = 0; i < 2; i++) {
    key.value = "glr_" + "a".repeat(64);
    await run.onclick();
    assert(!key.value && result.textContent.includes("test"));
    key.value = "unsent";
    d.querySelector("main").dispatchEvent(new w.Event("leave"));
    assert(!key.value && !result.textContent);
  }
  console.log("Interactive API request and repeated cleanup passed");
  dom.window.close();
})().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
