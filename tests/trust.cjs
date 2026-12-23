// Run after python build_demo.py with jsdom 26 and Node 22+.
const { JSDOM } = require("jsdom"),
  fs = require("fs"),
  vm = require("vm"),
  assert = require("node:assert");
(async () => {
  const dom = new JSDOM(fs.readFileSync("dist/trust/index.html", "utf8"), {
    url: "https://guardlens.ecak.dk/trust/#12345678-1234-1234-1234-123456789012",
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
      assert(url.endsWith("/rpc/trust_page"));
      assert.equal(opt.method, "POST");
      assert.equal(JSON.parse(opt.body).page, w.location.hash.slice(1));
      calls++;
      return {
        ok: true,
        json: async () => ({
          title: "<b>test</b>",
          runs: [
            {
              score: 72,
              blocked: true,
              saved: "2026-03-01",
              passed: 6,
              cases: 10,
            },
          ],
        }),
      };
    },
  });
  for (const script of d.scripts)
    if (script.src)
      await vm.runInContext(
        fs.readFileSync("dist" + script.getAttribute("src"), "utf8"),
        dom.getInternalVMContext(),
      );

  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(calls, 1);
  assert.equal(d.querySelector("#trustTitle").textContent, "<b>test</b>");
  assert.equal(d.querySelector("#trustTitle b"), null);
  assert.equal(d.querySelector("#trustScore").textContent, "72/100");
  assert.equal(d.querySelector("#trustGate").textContent, "Release blocked");
  w.location.hash = "invalid";
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert(d.querySelector("#trustResults").hidden);
  assert.equal(calls, 1);
  dom.window.close();
  console.log("Public trust display and invalid link passed");
})().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
