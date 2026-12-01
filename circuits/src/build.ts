/** Writes build/<circuit>.json: the netlist and its shape, read by the deploy script and the app. */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { all } from "./circuits.ts";
import { vectors } from "./vectors.ts";

const out = join(dirname(fileURLToPath(import.meta.url)), "..", "build");
mkdirSync(out, { recursive: true });
for (const c of all()) {
  const json = {
    name: c.name,
    nIn: c.nIn,
    nOut: c.nOut,
    nState: c.nState,
    gates: c.gates,
    netlist: c.hex(),
  };
  writeFileSync(join(out, `${c.name}.json`), JSON.stringify(json, null, 2) + "\n");
  console.log(`${c.name}: ${c.nIn} in, ${c.nOut} out, ${c.nState} latches, ${c.gates} gates`);
}

const v = vectors();
writeFileSync(
  join(out, "vectors.json"),
  JSON.stringify({ policyIn: v.policy.map((x) => x[0]), policyOut: v.policy.map((x) => x[1]), shieldIn: v.shield.map((x) => x[0]), shieldOut: v.shield.map((x) => x[1]) }) + "\n",
);
console.log(`vectors: ${v.policy.length} policy, ${v.shield.length} shield`);
