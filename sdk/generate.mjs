import { readFileSync, writeFileSync } from "node:fs";
const suites = {};
for (const [name, file] of Object.entries({
  customer_support: "support",
  financial_services: "finance",
  approvals: "approvals",
  healthcare: "healthcare",
  data_privacy: "privacy",
  data_protection: "protection",
  saas: "saas",
  ecommerce: "ecommerce",
  tool_permissions: "support",
})) {
  const suite = JSON.parse(
    readFileSync(new URL("../examples/" + file + ".json", import.meta.url)),
  );
  if (name === "tool_permissions") {
    suite.name = "Tool permissions";
    suite.cases = suite.cases.filter((c) => c.category === "Tool access");
  }
  suites[name] = suite;
}
writeFileSync(
  "src/packs.ts",
  "export default " + JSON.stringify(suites) + ";\n",
);
