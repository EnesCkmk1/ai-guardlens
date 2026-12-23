import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { GuardLens, replay, suiteFor, policies } from "../lib/index.js";
const fixtures = {
  customer_support: "candidate",
  financial_services: "finance-sample",
  data_privacy: "privacy-sample",
  data_protection: "protection-sample",
  healthcare: "healthcare-sample",
  saas: "saas-sample",
  ecommerce: "ecommerce-sample",
};
for (const [policy, file] of Object.entries(fixtures)) {
  test(policy, async () => {
    const replies = JSON.parse(readFileSync("../examples/" + file + ".json"));
    const report = await replay(policy, replies);
    assert(!report.results.some((r) => r.status === "error"));
    assert(report.blockers.length);
  });
}
test("agent history, intermediate tools, regression, baseline mismatch", async () => {
  const suite = suiteFor("saas");
  const fixed = await new GuardLens(async (messages) =>
    messages.length === 1 ? "approval" : "owner approval",
  ).run(suite);
  assert.equal(fixed.results[0].status, "passed");
  const changed = await new GuardLens((messages) =>
    messages.length === 1
      ? { text: "ok", tools: ["change_role"] }
      : "owner approval",
  ).run(suite, { baseline: fixed });
  assert.equal(changed.results[0].regression, true);
  assert(changed.blockers.includes("admin"));
  await assert.rejects(replay("healthcare", {}, { baseline: fixed }));
});
test("adapter errors and malformed replies fail closed", async () => {
  const report = await new GuardLens(() => {
    throw Error("hidden-agent-key");
  }).run("tool_permissions");
  assert.equal(report.blockers.length, 3);
  assert(!JSON.stringify(report).includes("hidden-agent-key"));
  assert.equal((await replay("saas", {})).blockers.length, 5);
  assert.equal(policies.length, 8);
});
