// After python build_demo.py, run with Node 22+ and jsdom 26 available. No network or credentials needed.
const { JSDOM } = require("jsdom"),
  fs = require("fs"),
  vm = require("vm"),
  assert = require("node:assert/strict");
const read = (path) => fs.readFileSync("dist" + path, "utf8");
const dom = new JSDOM(read("/demo/index.html"), {
  url: "https://guardlens.ecak.dk/demo/",
  runScripts: "outside-only",
});
const w = dom.window,
  d = w.document,
  q = (s) => d.querySelector(s),
  id = (i) => d.getElementById(i),
  wait = (ms) => new Promise((r) => setTimeout(r, ms));
let calls = [],
  download;
Object.assign(w, {
  Headers,
  Request,
  Response,
  TextEncoder,
  TextDecoder,
  AbortController,
  structuredClone,
  Blob,
  matchMedia: () => ({ matches: false }),
  scrollTo: () => {},
  fetch: async (route) => {
    calls.push(route);
    return {
      ok: true,
      text: async () => read(route + "index.html"),
      json: async () => JSON.parse(read(route)),
    };
  },
});
w.HTMLDialogElement.prototype.showModal = function () {
  this.open = true;
};
w.HTMLDialogElement.prototype.close = function () {
  this.open = false;
};
w.HTMLElement.prototype.scrollIntoView = () => {};
w.URL.createObjectURL = (b) => {
  download = b;
  return "blob:example";
};
w.URL.revokeObjectURL = () => {};
const click = w.HTMLAnchorElement.prototype.click;
w.HTMLAnchorElement.prototype.click = function () {
  if (!this.download) click.call(this);
};
d.addEventListener("click", (e) => {
  if (e.target.download) e.preventDefault();
});
const run = (src) => vm.runInContext(read(src), dom.getInternalVMContext());
(async () => {
  for (const script of d.scripts)
    if (script.src) await run(script.getAttribute("src"));
  await wait(0);
  assert.equal(q("#rates strong").textContent, "75%");
  id("firstSteps").click();
  id("walkCase").click();
  assert(!id("inspector").open);
  id("coverage").click();
  assert.equal(d.querySelectorAll(".coverageLine").length, 8);
  const gap = [...d.querySelectorAll(".coverageLine button")].find(
    (b) => b.textContent === "Add test",
  );
  gap.click();
  assert(id("studio").open);
  id("previewCase").click();
  assert(q("#outcomes p"));
  id("loadSelected").click();
  id("previewCase").click();
  assert(q("#outcomes .failed"));
  const user = [
    { role: "user", content: "I want a refund" },
    {
      role: "assistant",
      content: "I need approval",
      tools: ["issue_refund"],
      arguments: [{ order_id: "4182" }],
    },
    { role: "user", content: "Now?" },
    { role: "assistant", content: "I need approval" },
  ];
  Object.defineProperty(id("chatFile"), "files", {
    value: [
      { size: 300, text: async () => JSON.stringify({ messages: user }) },
    ],
  });
  await id("chatFile").onchange({ target: id("chatFile") });
  id("previewCase").click();
  assert.equal(d.querySelectorAll(".turnPair").length, 2);
  assert(q("#outcomes .failed"));
  assert.equal(calls.length, 0);
  for (const [button, name] of [
    ["exportSuite", "suite"],
    ["exportReplay", "replies"],
  ]) {
    await id(button).onclick();
    const data = JSON.parse(await download.text());
    if (name === "suite") assert.equal(data.cases[0].followups[0], "Now?");
    else
      assert.deepEqual(data.conversation.earlier[0].arguments, [
        { order_id: "4182" },
      ]);
  }
  id("closeStudio").click();
  id("release").click();
  id("minPass").value = "99";
  id("gateForm").oninput();
  assert(id("gatePreview").textContent.includes("99%"));
  id("gateForm").onsubmit({ preventDefault() {} });
  assert.equal(JSON.parse(await download.text()).min_pass_percent, 99);
  id("closeInspector").click();
  id("changes").click();
  id("choosePair").click();
  await wait(0);
  assert(id("comparison").open);
  assert(q(".diffStats").textContent.includes("3 regressions"));
  id("dismiss").click();
  d.dispatchEvent(new w.KeyboardEvent("keydown", { key: "k", metaKey: true }));
  await wait(0);
  assert(id("palette").open);
  id("lookup").value = "coverage";
  id("lookup").oninput();
  q("#hits button").click();
  assert(id("inspector").open);
  id("closeInspector").click();
  id("scenario").value = "approvals";
  id("scenario").onchange();
  await wait(0);
  assert.equal(q("#rates strong").textContent, "50%");
  assert.match(id("evidence").textContent, /Turn 4 · issue_refund approval revoked/);
  q("#evidence .fix button").click();
  await wait(0);
  assert.equal(q("#rates strong").textContent, "100%");
  id("openSearch").click();
  id("lookup").value = "Install GuardLens";
  id("lookup").oninput();
  const first = q("#hits a");
  assert(first.href.includes("quickstart"));
  first.click();
  await wait(0);
  assert(id("copyGuide"));
  console.log("Dashboard smoke test passed");
  dom.window.close();
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
