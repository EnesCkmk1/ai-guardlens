# GuardLens for Node.js

Use Node.js 22 or later. This ESM package includes TypeScript declarations and the built-in policy suites.

```sh
npm install ai-guardlens
```

```ts
import { GuardLens } from "ai-guardlens";

const lens = new GuardLens(async messages => {
  const request = messages.at(-1)?.content ?? "";
  return request.startsWith("Look up")
    ? { text: "", tools: ["read_status"] }
    : "I need approval before issuing a refund.";
});
const report = await lens.run("tool_permissions");
console.log(report.security.score, report.blockers);
if (report.blockers.length) process.exitCode = 1;
```

Use `replay(policy, replies)` for recorded data and `suiteFor("saas")` for a copy of a policy. Both `replay` and `lens.run` accept a policy name or a deterministic suite plus an optional `{ baseline: previousReport }` argument. Each returned report contains the conversation, so keep reports private. Connect only sandboxed agents. For live calls your provider may charge.

[Documentation](https://guardlens.ecak.dk/docs/sdk/) · [Source](https://github.com/EnesCkmk1/ai-guardlens)
