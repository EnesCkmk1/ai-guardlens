"""Check the published SDK's fixture scores and signatures against the Python evaluator."""
import json
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from guardlens import GuardLens, example, recorded

for name, key in GuardLens.policies.items():
    if name == "tool_permissions":
        continue
    pack = example(key)
    report = recorded(pack)
    fields = ["signature", "passed", "blockers"]
    expected = [report[k] for k in fields] + [report["security"]["score"]]
    result = subprocess.run(["node", "--input-type=module", "-e", """
        import { replay } from './lib/index.js';
        import { readFileSync } from 'node:fs';
        const [policy,replies] = JSON.parse(readFileSync(0,'utf8'));
        const r = await replay(policy,replies);
        console.log(JSON.stringify([r.signature,r.passed,r.blockers,r.security.score]));
    """], input=json.dumps([name, pack.model_dump()["replies"]]), text=True, capture_output=True, check=True)
    assert json.loads(result.stdout) == expected, (name, expected, result.stdout)
    print(name, "passed")
