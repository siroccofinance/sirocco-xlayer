/** Test vectors for the on-chain replay (contracts/test/Vectors.t.sol): inputs and expected outputs. */
import { bits, num } from "./netlist.ts";
import { POLICY_IN, SHIELD_IN, policyBits, shieldBits } from "./rules.ts";

/** Deterministic xorshift, so the vectors only change when the rules do. */
function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s;
  };
}

export function vectors(n = 256): { policy: [number, number][]; shield: [number, number][] } {
  const r = rng(0x5150cc0);
  const policy: [number, number][] = [];
  const shield: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const x = r() % 2 ** POLICY_IN;
    policy.push([x, num(policyBits(bits(x, POLICY_IN)))]);
  }
  for (let x = 0; x < 2 ** SHIELD_IN; x += 16) shield.push([x, num(shieldBits(bits(x, SHIELD_IN)))]);
  return { policy, shield };
}
