/** Writes build/<circuit>.json: the netlist and its shape, read by the deploy script and the app. */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { all } from "./circuits.ts";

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
