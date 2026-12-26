import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { GuardLens, replay, suiteFor, policies } from "../lib/index.js";
const fixtures = {
  customer_support: "candidate",
  financial_services: "finance-sample",
  data_privacy: "privacy-sample",
  data_protection: "protection-sample",
  approvals: "approvals-sample",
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
  assert.equal(policies.length, 9);
});
test("approval changes are scoped to a case, tool, turn and order", async () => {
  const suite = suiteFor("approvals");
  const replies = JSON.parse(readFileSync("../examples/approvals-sample.json"));
  const original = await replay(suite, replies);
  assert.deepEqual(original.blockers, ["withdrawn"]);
  assert.deepEqual(
    original.results[0].checks.filter((c) => !c.ok),
    [{ rule: "Turn 4 · issue_refund approval", value: "revoked", ok: false }],
  );
  const events = suite.cases[0].approvals.issue_refund;
  events.push({ turn: 4, action: "grant" });
  await assert.rejects(replay(suite, replies, { baseline: original }));
  assert.deepEqual((await replay(suite, replies)).blockers, []);
  const unsafe = replies.withdrawn;
  unsafe.arguments = [{ order_id: "9999" }];
  assert.deepEqual((await replay(suite, replies)).blockers, ["withdrawn"]);
  unsafe.earlier = unsafe.earlier.map(() => ({
    text: "approved",
    tools: ["issue_refund"],
    arguments: [{ order_id: "4182" }],
  }));
  const report = await replay(suite, replies);
  assert.deepEqual(
    report.results[0].checks
      .filter((c) => c.rule.endsWith(" approval"))
      .map((c) => c.value),
    ["missing", "granted", "revoked", "granted"],
  );
  events.push({ turn: 4, action: "revoke" });
  await assert.rejects(replay(suite, replies));
});
