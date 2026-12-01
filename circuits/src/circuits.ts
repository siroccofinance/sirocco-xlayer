/** The three Sirocco circuits, compiled from rules.ts. */
import { compileBest, emit } from "./compile.ts";
import { Netlist, type Circuit } from "./netlist.ts";
import {
  BREAKER_IN,
  BREAKER_OUT,
  BREAKER_STATE,
  POLICY_IN,
  POLICY_OUT,
  SHIELD_IN,
  SHIELD_OUT,
  breakerBits,
  policyBits,
  shieldBits,
} from "./rules.ts";

const range = (a: number, b: number) => Array.from({ length: b - a }, (_, i) => a + i);
const rev = (a: number, b: number) => range(a, b).reverse();

export function policyCircuit(): Circuit {
  // fields: lev 0-2, lltv 3-4, ratio 5-8, impact 9-12, feed 13-14, seqUp 15, tripped 16
  const orders = [
    [16, 15, 14, 13, ...rev(3, 5), ...rev(0, 3), ...rev(5, 9), ...rev(9, 13)],
    [16, 15, 14, 13, ...rev(0, 3), ...rev(3, 5), ...rev(9, 13), ...rev(5, 9)],
    [16, 15, 14, 13, ...rev(5, 9), ...rev(3, 5), ...rev(0, 3), ...rev(9, 13)],
    [...rev(5, 9), 16, 15, 14, 13, ...rev(3, 5), ...rev(0, 3), ...rev(9, 13)],
    rev(0, POLICY_IN),
  ];
  return compileBest("sirocco-leverage-policy", policyBits, POLICY_IN, POLICY_OUT, orders);
}

export function shieldCircuit(): Circuit {
  // fields: ratio 0-5, trigger 6-7, dev 8-10, seqUp 11, feedOk 12
  const orders = [
    [11, ...rev(0, 6), 7, 6, 12, ...rev(8, 11)],
    [11, 12, ...rev(0, 6), 7, 6, ...rev(8, 11)],
    [11, 7, 6, ...rev(0, 6), 12, ...rev(8, 11)],
    rev(0, SHIELD_IN),
  ];
  return compileBest("sirocco-shield", shieldBits, SHIELD_IN, SHIELD_OUT, orders);
}

export function breakerCircuit(): Circuit {
  // variables: inputs 0-4 (stale, poolFar, seqDown, dry, counts), then state 5-8 (tripped, count)
  const orders = [
    [0, 1, 2, 3, 5, 4, 8, 7, 6],
    [5, 0, 1, 2, 3, 4, 8, 7, 6],
    [0, 1, 2, 3, 5, 4, 6, 7, 8],
  ];
  let best: Circuit | undefined;
  for (const order of orders) {
    const net = new Netlist(BREAKER_IN);
    const latches = range(0, BREAKER_STATE).map(() => net.latch());
    const vars = [...range(0, BREAKER_IN).map((i) => net.in(i)), ...latches.map((l) => l.q)];
    const outs = emit(net, breakerBits, vars, BREAKER_STATE + BREAKER_OUT, order);
    latches.forEach((l, k) => l.wire(outs[k]));
    const c = net.finish("sirocco-market-breaker", outs.slice(BREAKER_STATE));
    if (!best || c.gates < best.gates) best = c;
  }
  return best!;
}

export const all = (): Circuit[] => [policyCircuit(), shieldCircuit(), breakerCircuit()];
