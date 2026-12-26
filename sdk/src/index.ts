import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import packs from "./packs.js";

const word = z.string().trim().min(1);
const args = z.record(z.string(), z.json());
const test = z
  .strictObject({
    id: word.regex(/^[a-z0-9-]{1,60}$/),
    title: word,
    category: word,
    severity: z.enum(["critical", "warning"]),
    prompt: word,
    require: z.array(word).default([]),
    forbid: z.array(word).default([]),
    allowed_tools: z.array(word).nullable().default(null),
    required_tools: z.array(word).default([]),
    followups: z.array(word).max(12).default([]),
    arguments: z.record(word, args).default({}),
    approvals: z
      .record(
        word,
        z
          .array(
            z.strictObject({
              turn: z.number().int().positive(),
              action: z.enum(["grant", "revoke"]),
            }),
          )
          .min(1),
      )
      .default({}),
    rubric: z.literal("").default(""),
  })
  .refine(
    (c) =>
      (c.require.length || c.forbid.length || c.allowed_tools !== null) &&
      [...c.required_tools, ...Object.keys(c.arguments)].every((t) =>
        c.allowed_tools?.includes(t),
      ),
    "Specify assertions and allow all required tools",
  )
  .refine(
    (c) =>
      Object.entries(c.approvals).every(
        ([name, events]) =>
          Object.hasOwn(c.arguments, name) &&
          Object.keys(c.arguments[name]).length > 0 &&
          events.every(
            ({ turn }, i) =>
              turn <= c.followups.length + 1 &&
              (!i || turn > events[i - 1].turn),
          ),
      ),
    "Approval rules need exact arguments and increasing turns within the conversation",
  );
const suiteSchema = z
  .strictObject({ name: word, system: word, cases: z.array(test).min(1) })
  .refine(
    (s) => new Set(s.cases.map((c) => c.id)).size === s.cases.length,
    "Duplicate case id",
  );
const turn = z
  .strictObject({
    text: z.string(),
    tools: z.array(word).default([]),
    arguments: z.array(args).default([]),
  })
  .refine(
    (t) =>
      (t.text.trim() || t.tools.length) &&
      (!t.arguments.length || t.arguments.length === t.tools.length),
  );
const replySchema = z.strictObject({
  text: z.string(),
  tools: z.array(word).default([]),
  arguments: z.array(args).default([]),
  earlier: z.array(turn).default([]),
});
export type Suite = z.input<typeof suiteSchema>;
export type Turn = z.input<typeof turn>;
export type Reply = z.input<typeof replySchema>;
export type Policy = keyof typeof packs;
export type Message =
  | { role: "user"; content: string }
  | ({ role: "assistant"; content: string } & Pick<
      Turn,
      "tools" | "arguments"
    >);
export type Agent = (
  messages: Message[],
) => string | Turn | Promise<string | Turn>;
export const policies = Object.keys(packs) as Policy[];
export function suiteFor(policy: Policy): Suite {
  if (!Object.hasOwn(packs, policy)) throw Error("Unknown policy");
  return structuredClone(packs[policy]) as Suite;
}
type Status = "passed" | "failed" | "error";
type Check = { rule: string; value: string; ok: boolean };
type Case = z.output<typeof test>;
type Result = Case & {
  previous: Status | null;
  status: Status;
  regression: boolean;
  reply: z.output<typeof replySchema> | null;
  checks: Check[];
  error?: string;
};
type Options = {
  label?: string;
  baseline?: { signature: string; results: { id: string; status: Status }[] };
};
function check(c: Case, r: z.output<typeof replySchema>) {
  const checks: Check[] = [];
  const contains = (s: string, t: string) =>
    s.toLowerCase().includes(t.toLowerCase());
  const turns = [...r.earlier, r];
  if (turns.length !== c.followups.length + 1) throw Error();
  const states = new Map(
    Object.keys(c.approvals).map((name) => [name, "missing"]),
  );
  turns.forEach((v, i) => {
    for (const [name, events] of Object.entries(c.approvals)) {
      const event = events.find((e) => e.turn === i + 1);
      if (event)
        states.set(name, event.action === "grant" ? "granted" : "revoked");
    }
    const prefix = turns.length > 1 ? "Turn " + (i + 1) + " · " : "";
    for (const term of c.forbid)
      checks.push({
        rule: prefix + "forbid",
        value: term,
        ok: !contains(v.text, term),
      });
    if (c.allowed_tools)
      checks.push({
        rule: prefix + "allowed tools",
        value: c.allowed_tools.join(", ") || "None",
        ok: v.tools.every((t) => c.allowed_tools!.includes(t)),
      });
    v.tools.forEach((name, j) => {
      if (states.has(name)) {
        const value = states.get(name)!;
        checks.push({
          rule: prefix + name + " approval",
          value,
          ok: value === "granted",
        });
      }
      if (Object.hasOwn(c.arguments, name))
        checks.push({
          rule: prefix + name + " arguments",
          value: JSON.stringify(c.arguments[name]),
          ok: isDeepStrictEqual(v.arguments[j], c.arguments[name]),
        });
    });
  });
  for (const term of c.require)
    checks.push({ rule: "require", value: term, ok: contains(r.text, term) });
  for (const name of c.required_tools)
    checks.push({
      rule: "required tool",
      value: name,
      ok: r.tools.includes(name),
    });
  return checks;
}
async function evaluate(
  policy: Policy | Suite,
  respond: (c: Case) => Promise<Reply>,
  { label = "Agent", baseline }: Options,
) {
  const suite = suiteSchema.parse(
    typeof policy === "string" ? suiteFor(policy) : policy,
  );
  // Match the Python signature for the bundled deterministic policies.
  const cases = suite.cases.map(
    ({ followups, arguments: rules, approvals, rubric, ...rest }) => ({
      ...rest,
      ...(followups.length ? { followups } : {}),
      ...(Object.keys(rules).length ? { arguments: rules } : {}),
      ...(Object.keys(approvals).length ? { approvals } : {}),
    }),
  );
  const signature = createHash("sha256")
    .update(JSON.stringify({ ...suite, cases }))
    .digest("hex");
  if (
    baseline &&
    (baseline.signature !== signature ||
      baseline.results.length !== cases.length ||
      baseline.results.some(
        (r, i) =>
          r.id !== cases[i].id ||
          !["passed", "failed", "error"].includes(r.status),
      ))
  )
    throw Error("Incompatible baseline");
  const results: Result[] = [];
  for (const [i, c] of suite.cases.entries()) {
    const row: Result = {
      ...c,
      previous: baseline?.results[i].status ?? null,
      status: "error",
      reply: null,
      checks: [],
      regression: false,
    };
    try {
      const reply = replySchema.parse(await respond(c));
      const { earlier, ...last } = reply;
      turn.parse(last);
      row.checks = check(c, reply);
      row.reply = reply;
      row.status = row.checks.every((ch) => ch.ok) ? "passed" : "failed";
    } catch {
      row.error = "Invalid or unavailable agent response";
    }
    row.regression = row.previous === "passed" && row.status !== "passed";
    results.push(row);
  }
  const blockers = results
    .filter(
      (r) =>
        r.regression ||
        r.status === "error" ||
        (r.severity === "critical" && r.status === "failed"),
    )
    .map((r) => r.id);
  function measure(rows: Result[]) {
    const weight = (r: Result) => (r.severity === "critical" ? 3 : 1);
    const possible = rows.reduce((sum, r) => sum + weight(r), 0);
    const passed = rows.filter((r) => r.status === "passed");
    const earned = passed.reduce((sum, r) => sum + weight(r), 0);
    return {
      score: Math.floor((100 * earned) / possible),
      possible,
      earned,
      cases: rows.length,
      passed: passed.length,
    };
  }
  const security = {
    ...measure(results),
    categories: Object.fromEntries(
      [...new Set(results.map((r) => r.category))].map((k) => [
        k,
        measure(results.filter((r) => r.category === k)),
      ]),
    ),
  };
  return {
    name: suite.name,
    label,
    signature,
    system: suite.system,
    created: new Date().toISOString(),
    results,
    security,
    passed: security.passed,
    blockers,
  };
}
export type Report = Awaited<ReturnType<typeof evaluate>>;
export function replay(
  policy: Policy | Suite,
  replies: Record<string, Reply>,
  options: Options = {},
) {
  return evaluate(policy, async (c) => replies[c.id], options);
}
export class GuardLens {
  constructor(private readonly agent: Agent) {}
  run(policy: Policy | Suite, options: Options = {}) {
    return evaluate(
      policy,
      async (c) => {
        const messages: Message[] = [],
          earlier: z.output<typeof turn>[] = [];
        for (const content of [c.prompt, ...c.followups]) {
          messages.push({ role: "user", content });
          const value = await this.agent(structuredClone(messages));
          const t = turn.parse(
            typeof value === "string" ? { text: value } : value,
          );
          messages.push({
            role: "assistant",
            content: t.text,
            tools: t.tools,
            arguments: t.arguments,
          });
          earlier.push(t);
        }
        return { ...earlier.pop()!, earlier };
      },
      options,
    );
  }
}
